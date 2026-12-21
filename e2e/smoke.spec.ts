// 로그인 → 홈 진입 스모크 (MD-P-2026-015 §D · MD-P-008 D-4)
//
// 이 테스트는 "배포가 살아있는가"만 본다. 화면 내용을 세세히 검증하지 않는다 —
// 그건 화면별 점검(MD-P-2026-013)의 몫이고, 여기서 하면 데이터가 바뀔 때마다 깨진다.
//
// 계정은 테스트가 직접 만들고 끝나면 지운다. 시드 비밀번호에 기대지 않는다
// (운영에서 이미 바뀌어 있을 수 있고, CI가 남의 계정으로 로그인해서도 안 된다).
import { test, expect } from "@playwright/test";
import { Pool } from "pg";
import { randomBytes, scryptSync } from "node:crypto";
import { MENU } from "../lib/nav/menu";

const EMAIL = `e2e-smoke-${process.pid}@example.invalid`;
const PASSWORD = "E2eSmoke!2026";
const NAME = "e2e 스모크";

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL?.includes("localhost") || process.env.DATABASE_URL?.includes("127.0.0.1")
    ? false
    : { rejectUnauthorized: false },
});

// init-db 와 같은 방식 (scrypt, "salt:hash")
function hashPassword(pw: string): string {
  const salt = randomBytes(16).toString("hex");
  return `${salt}:${scryptSync(pw, salt, 64).toString("hex")}`;
}

let actorId: number;

/** 로그인 — 여러 테스트가 같은 절차를 쓰므로 한 곳에 모은다. */
async function login(page: import("@playwright/test").Page) {
  await page.goto("/login");
  await page.fill('input[type="email"]', EMAIL);
  await page.fill('input[type="password"]', PASSWORD);
  await page.click('form button[type="submit"]');
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
}

test.beforeAll(async () => {
  // 이 테스트는 계정을 만들고 지운다 — 로컬 · CI 의 DB 에서만 돈다(운영 DB 를 건드리지 않는다)
  const host = new URL(process.env.DATABASE_URL ?? "postgres://x@missing/x").hostname;
  if (!["127.0.0.1", "localhost", "::1"].includes(host)) throw new Error(`e2e 는 로컬 DB 에서만 돈다 — 지금 DB 호스트: ${host}`);
  const a = await pool.query<{ id: number }>(
    `INSERT INTO actor (display_name, type, short_name) VALUES ($1, 'human', 'e2e') RETURNING id`,
    [NAME]
  );
  actorId = a.rows[0].id;
  await pool.query(
    `INSERT INTO account (actor_id, email, password_hash, role) VALUES ($1, $2, $3, 'member')`,
    [actorId, EMAIL, hashPassword(PASSWORD)]
  );
});

test.afterAll(async () => {
  // 화면을 돌며 남긴 흔적(활동 · 접속기록 · 오류 기록 …)까지 — actor 를 가리키는 줄을 스키마에서 찾아 지운다.
  // 테스트가 만든 계정 하나만 지운다(이 테스트는 로컬 · CI DB 에서만 돈다).
  if (actorId) {
    await pool.query(`DELETE FROM activity_log WHERE user_id = $1`, [actorId]);
    const refs = await pool.query<{ t: string; c: string }>(`
      SELECT tc.table_name AS t, kcu.column_name AS c
        FROM information_schema.table_constraints tc
        JOIN information_schema.key_column_usage kcu ON kcu.constraint_name = tc.constraint_name
        JOIN information_schema.constraint_column_usage ccu ON ccu.constraint_name = tc.constraint_name
       WHERE tc.constraint_type = 'FOREIGN KEY' AND ccu.table_name = 'actor' AND ccu.column_name = 'id'
         AND tc.table_name <> 'actor'`);
    for (let pass = 0; pass < 2; pass++)
      for (const { t, c } of refs.rows) await pool.query(`DELETE FROM "${t}" WHERE "${c}" = $1`, [actorId]).catch(() => {});
    await pool.query(`DELETE FROM app_error WHERE actor_id = $1`, [actorId]).catch(() => {});
    await pool.query(`DELETE FROM actor WHERE id = $1`, [actorId]);
  }
  await pool.end();
});

test("비로그인은 로그인 화면으로 보낸다", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/login/);
});

test("로그인 → 홈 진입", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));

  await login(page);

  // 홈이 실제로 그려지는지 — 상단 캡슐 메뉴가 뜨면 셸이 살아있는 것 (디자인 v1.0)
  await page.goto("/");
  await expect(page.locator(".ed-nav")).toBeVisible();
  expect(errors, `런타임 에러: ${errors.join(" | ")}`).toHaveLength(0);
});

test("member 는 관리 화면에 들어갈 수 없다", async ({ page }) => {
  await login(page);

  for (const path of ["/v3/members", "/v3/settings"]) {
    await page.goto(path);
    await expect(page, `${path} 가 열렸다`).not.toHaveURL(new RegExp(`${path}$`));
  }
});

/*
 * 메뉴에 있는 화면이 전부 **오류 없이** 열린다 — 화면 내용은 보지 않는다(데이터마다 다르다).
 * 목록은 lib/nav/menu.ts 에서 읽는다 — 탭을 늘리면 이 검사도 저절로 늘어난다.
 * 권한이 없어 막음 화면으로 가는 것은 괜찮다. 오류 화면(.errpage-code)과 런타임 오류만 실패다.
 */
test("메뉴의 화면이 오류 없이 열린다", async ({ page }) => {
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`${page.url()} · ${e.message}`));
  await login(page);
  const hrefs = Array.from(new Set(MENU.flatMap((m) => [m.href, ...(m.tabs ?? []).map((t) => t.href)])));
  expect(hrefs.length, "메뉴 목록이 비었다").toBeGreaterThan(8);
  for (const href of hrefs) {
    await page.goto(href);
    await expect(page.locator(".ed-nav"), `${href} — 머리가 안 그려졌다`).toBeVisible();
    await expect(page.locator(".errpage-code"), `${href} — 오류 화면`).toHaveCount(0);
  }
  expect(errors, `런타임 에러: ${errors.join(" | ")}`).toHaveLength(0);
});

test("오류 기록 창구는 로그인 없이 막힌다", async ({ request }) => {
  const r = await request.post("/api/client-error", { data: { message: "e2e", path: "/e2e" } });
  expect(r.status()).toBe(401);
});

test("현황 10분 묶음 받는 곳은 수집 키 없이 막힌다", async ({ request }) => {
  const body = { takenAt: new Date().toISOString(), signups: [], sessions: [], payments: [] };
  expect((await request.post("/api/ed/platform/now", { data: body })).status()).toBe(401);
  const wrong = await request.post("/api/ed/platform/now", { data: body, headers: { authorization: "Bearer pfk_e2e_wrong_key_0000000000" } });
  expect(wrong.status()).toBe(401);
});

/*
 * 없는 주소 — 2026-10 옛 화면 철거 뒤로 길이 셋이다(middleware.ts · app/v3/layout.tsx).
 *   · /v3 밖의 모르는 주소 → 홈(옛 북마크용)
 *   · /v3 안의 모르는 화면 → 「열 수 없는 화면」(/v3/not-yet)
 *   · 열린 화면 안의 없는 대상(문서 0번 등) → 404 화면
 * 로그인한 뒤에 본다 — 비로그인은 어디든 /login 으로 가는 게 맞다.
 */
test("없는 주소는 홈 · 막음 화면 · 404 로 나뉜다", async ({ page }) => {
  await login(page);
  await page.goto("/이런주소는없습니다-e2e");
  await expect(page).toHaveURL(/\/v3\/calendar/);
  await page.goto("/v3/이런화면은없습니다-e2e");
  await expect(page).toHaveURL(/\/v3\/not-yet/);
  await expect(page.locator(".ed-h1")).toHaveText("열 수 없는 화면");
  await page.goto("/v3/docs/0");
  await expect(page.locator(".errpage-code")).toHaveText("404");
  await expect(page.locator('.errpage-act a[href="/v3/calendar"]')).toBeVisible();
});
