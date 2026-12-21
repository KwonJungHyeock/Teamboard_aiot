// 배포(프로덕션 빌드) 때 마이그레이션을 한 번 적용한다 — BACKLOG B-29 「요청이 마이그레이션을 짊어진다」 (2026-12-21).
//
//   package.json "build": "node scripts/db/migrate-at-build.mjs && next build"
//
// ── 규칙 ──────────────────────────────────────────────────────────
//   · 프로덕션 빌드(VERCEL_ENV=production)에서만 돈다. 미리보기 · 로컬 빌드는 건너뛴다
//     — 미리보기가 프로덕션 DB 주소를 받아도 가지 브랜치의 마이그레이션이 운영에 들어가지 않게.
//   · 러너는 lib/core/migrate.ts **그대로**다(tsc 로 컴파일해서 부른다). 두 벌을 만들지 않는다.
//   · DB 에 닿지 못하면(주소 없음 · 연결 실패) 경고만 하고 빌드를 계속한다 —
//     그때는 지금처럼 첫 요청의 ensureMigrated() 가 적용한다(예비로 남겨 둔다).
//   · 마이그레이션 SQL 이 실패하면 **빌드를 멈춘다.** 새 배포가 안 올라가고 지금 사이트가 그대로 돈다.
//     (전에는 새 배포가 올라간 뒤 첫 요청에서 실패해 사이트 전체가 500 이 됐다 — 0031)
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { rmSync } from "node:fs";
import path from "node:path";
import pg from "pg";

const env = process.env.VERCEL_ENV;
if (env !== "production") { console.log(`[migrate-at-build] 건너뜀 — VERCEL_ENV=${env ?? "없음"} (프로덕션 빌드에서만)`); process.exit(0); }
if (!process.env.DATABASE_URL) { console.warn("[migrate-at-build] 건너뜀 — DATABASE_URL 없음. 첫 요청이 적용한다"); process.exit(0); }

const REPO = process.cwd(), OUT = path.join(REPO, ".migrate-build");
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 2, connectionTimeoutMillis: 10000 });
try {
  try { await pool.query("SELECT 1"); } catch (e) {
    console.warn(`[migrate-at-build] DB 에 닿지 못해 건너뜀 (${e.code ?? e.message}). 첫 요청이 적용한다`);
    process.exit(0);
  }
  execFileSync(path.join(REPO, "node_modules", ".bin", "tsc"),
    [path.join(REPO, "lib", "core", "migrate.ts"), "--outDir", OUT, "--module", "commonjs", "--moduleResolution", "node", "--target", "es2022", "--skipLibCheck", "--esModuleInterop"],
    { stdio: "inherit" });
  const { runMigrations } = createRequire(import.meta.url)(path.join(OUT, "migrate.js"));
  const r = await runMigrations(pool);
  console.log(`[migrate-at-build] 적용 ${r.applied.length}건${r.applied.length ? ` (${r.applied.join(", ")})` : ""} · 이미 적용 ${r.alreadyDone}건${r.missing.length ? ` · 빠진 것 ${r.missing.join(", ")}` : ""}`);
} catch (e) {
  console.error(`[migrate-at-build] 마이그레이션 실패 — 빌드를 멈춘다(지금 사이트는 그대로): ${e.message}`);
  process.exitCode = 1;
} finally {
  rmSync(OUT, { recursive: true, force: true });
  await pool.end().catch(() => {});
}
