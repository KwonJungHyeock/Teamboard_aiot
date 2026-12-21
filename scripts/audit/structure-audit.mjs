// 폴더 지도를 지키는가 — docs/STRUCTURE.md 의 규칙을 글이 아니라 검사로 (2026-12-21 정리).
//
//   node scripts/audit/structure-audit.mjs
//
// 브라우저도 DB 도 안 쓴다. 파일만 읽는다. 그래서 CI 에서도 언제든 돌린다.
//
// ── 무엇을 보나 ──────────────────────────────────────────────────
//   ⓪ 깨진 가져오기 ./ · @/ 로 부르는데 파일이 없다(.mjs 는 tsc 가 안 봐서 돌려 봐야 드러난다).
//   ① 자리      lib · components · scripts 바로 밑에 파일을 두지 않는다 — 폴더(영역)에 넣는다.
//               영역 이름은 아래 목록에 있는 것만. 새 영역은 목록과 STRUCTURE.md 를 함께 고친다.
//               CSS 는 styles/ 에만, app/ 에는 Next 주소 파일만, docs/ 에는 캡처를 두지 않는다.
//   ② 방향      lib 은 화면(components · app)을 부르지 않는다. components 는 app 을 부르지 않는다.
//   ③ 안 쓰는 파일   주소 파일 · middleware · scripts · e2e 에서 따라가 닿지 않는 lib · components · styles 파일.
//   ④ 안 쓰는 export  어디서도 안 부르고 자기 파일 안에서도 안 쓰는 이름 — 지우거나 export 를 뗀다.
//   ⑤ 이름      폴더 · lib 파일은 소문자-줄표, 화면 부품(.tsx)은 대문자로 시작하거나 소문자-줄표.
//   ⑥ 가져오기 꼴  lib 안은 상대 경로만(검사기가 tsc 로 lib 파일을 따로 컴파일한다 — @/ 를 못 푼다).
//               components · app 은 다른 폴더면 @/, 같은 폴더면 ./ — ../ 로 거슬러 오르지 않는다(app 의 _ 도우미는 예외).
//   ⑦ 검사가 살아 있다 — 훑은 파일 수가 0 이면 통과가 아니라 미측정이다.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const AREAS = {
  lib: ["core", "files", "ai", "nav", "activity", "home", "work", "goals", "meeting", "report", "docs", "insight"],
  components: ["common", "shell", "home", "work", "meeting", "report", "docs", "insight", "account"],
  scripts: ["audit", "screen", "walk", "db", "lib"],
};
const ROUTE_FILE = /^(page|layout|route|error|global-error|not-found|loading|template|default|manifest|robots|sitemap|icon|apple-icon|opengraph-image|twitter-image)\.(tsx?|js)$/;
const IMAGE = /\.(png|jpe?g|webp|gif|pdf|mp4|mov|webm)$/i;

// 디스크가 아니라 git 이 아는 파일(추적 + 무시 안 된 새 파일) — 로컬에 찍힌 캡처 · 빌드 찌꺼기에 흔들리지 않는다
const FILES = execFileSync("git", ["ls-files", "-co", "--exclude-standard"], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 })
  .split("\n").filter((f) => f && fs.existsSync(f));
const walk = (dir) => FILES.filter((f) => f.startsWith(dir + "/"));
const rel = (p) => p.split(path.sep).join("/");

const results = [];
const check = (name, bad, note = "") => {
  results.push({ name, bad });
  console.log(`${bad.length ? "FAIL" : "OK  "} ${name.padEnd(28)} ${bad.length}자리${note ? ` — ${note}` : ""}`);
  for (const b of bad.slice(0, 30)) console.log(`       ${b}`);
  if (bad.length > 30) console.log(`       … 외 ${bad.length - 30}`);
};

/* ── ① 자리 ───────────────────────────────────────────────────── */
const place = [];
for (const [root, ok] of Object.entries(AREAS)) {
  const here = walk(root).map((f) => f.slice(root.length + 1));
  for (const f of here.filter((f) => !f.includes("/"))) place.push(`${root}/${f} — ${root} 바로 밑 파일. 영역 폴더(${ok.join(" · ")})에 넣는다`);
  for (const d of new Set(here.filter((f) => f.includes("/")).map((f) => f.split("/")[0])))
    if (!ok.includes(d)) place.push(`${root}/${d}/ — 목록에 없는 영역. 있는 영역에 넣거나 목록 · STRUCTURE.md 를 함께 고친다`);
}
const all = ["app", "components", "lib", "styles", "docs", "scripts"].flatMap((d) => walk(d)).map(rel);
for (const f of all) {
  if (f.endsWith(".css") && !f.startsWith("styles/")) place.push(`${f} — CSS 는 styles/ 에만`);
  if (f.startsWith("styles/") && !f.endsWith(".css")) place.push(`${f} — styles/ 에는 CSS 만`);
  if (f.startsWith("app/") && /\.(tsx?|js)$/.test(f) && !ROUTE_FILE.test(path.basename(f)) && !path.basename(f).startsWith("_"))
    place.push(`${f} — app/ 에는 Next 주소 파일만(page · layout · route …). 부품은 components/, 규칙은 lib/`);
  if (f.startsWith("docs/") && IMAGE.test(f)) place.push(`${f} — 캡처 · 시안 사진은 저장소에 넣지 않는다(공개 저장소)`);
  if (f.startsWith("scripts/") && f.split("/").length === 2 && f.endsWith(".mjs")) place.push(`${f} — scripts 바로 밑`);
}
check("①-자리", place);

/* ── 가져오기 그래프 ─────────────────────────────────────────────── */
const SRC = [...walk("app"), ...walk("components"), ...walk("lib"), ...walk("styles"), ...walk("scripts"), ...walk("e2e"),
  "middleware.ts", "playwright.config.ts", "next.config.mjs"].map(rel).filter((f) => /\.(tsx?|mjs|css)$/.test(f) && fs.existsSync(f));
const SET = new Set(SRC);
const EXTS = ["", ".ts", ".tsx", ".mjs", ".js", ".css", "/index.ts", "/index.tsx"];
const resolve = (from, spec) => {
  let base;
  if (spec.startsWith("@/")) base = spec.slice(2);
  else if (spec.startsWith(".")) base = rel(path.normalize(path.join(path.dirname(from), spec)));
  else return null;
  for (const e of EXTS) if (SET.has(base + e)) return base + e;
  return null;
};
const IMPORT = /(?:\bfrom|\bimport|\brequire)\s*\(?\s*["']([@.][^"'\n]*)["']/g;
const edges = new Map();
const text = new Map();
const broken = [];
for (const f of SRC) {
  const s = fs.readFileSync(f, "utf8");
  text.set(f, s);
  const out = [];
  for (const m of s.matchAll(IMPORT)) {
    const t = resolve(f, m[1]);
    if (t) out.push(t);
    else if (/^(@\/|\.)/.test(m[1])) broken.push(`${f} — "${m[1]}" 를 못 찾는다`);   // .mjs 는 tsc 가 안 본다 — 여기서 잡는다
  }
  edges.set(f, out);
}
check("⓪-깨진-가져오기", broken);

/* ── ② 방향 ───────────────────────────────────────────────────── */
const dir = [];
for (const [f, out] of edges) for (const t of out) {
  if (f.startsWith("lib/") && (t.startsWith("components/") || t.startsWith("app/"))) dir.push(`${f} → ${t} — lib 은 화면을 부르지 않는다`);
  if (f.startsWith("components/") && t.startsWith("app/")) dir.push(`${f} → ${t} — 부품이 주소 파일을 부른다`);
}
check("②-방향", dir);

/* ── ③ 안 쓰는 파일 ──────────────────────────────────────────────── */
// scripts/lib 은 진입점이 아니다 — 아무 검사기도 안 부르면 안 쓰는 파일이다
const isEntry = (f) => (f.startsWith("app/") && ROUTE_FILE.test(path.basename(f))) || /^scripts\/(audit|screen|walk|db)\//.test(f) || f.startsWith("e2e/") ||
  ["middleware.ts", "playwright.config.ts", "next.config.mjs"].includes(f);
const seen = new Set();
const stack = SRC.filter(isEntry);
while (stack.length) { const f = stack.pop(); if (seen.has(f)) continue; seen.add(f); for (const t of edges.get(f) ?? []) stack.push(t); }
const orphan = SRC.filter((f) => /^(lib|components|styles|scripts\/lib)\//.test(f) && !seen.has(f));
check("③-안-쓰는-파일", orphan, "어디서도 안 부른다. 지우거나, 쓸 자리에서 부른다");

/* ── ④ 안 쓰는 export ─────────────────────────────────────────────── */
// 문자열 안의 /* (accept="image/*") 는 주석이 아니다 — 줄 처음이나 빈칸 뒤의 /* 만 주석으로 본다
const stripComments = (s) => s.replace(/(^|\s)\/\*[\s\S]*?\*\//g, "$1").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
const code = new Map(SRC.map((f) => [f, stripComments(text.get(f))]));
const EXPORT = /export\s+(?:async\s+)?(?:function\*?|const|let|class|type|interface|enum)\s+([A-Za-z_$][\w$]*)/g;
const unused = [];
let exported = 0;
for (const f of SRC.filter((f) => /^(lib|components)\/.*\.tsx?$/.test(f))) {
  const own = code.get(f);
  for (const m of own.matchAll(EXPORT)) {
    const name = m[1]; exported++;
    const word = new RegExp(`\\b${name.replace(/\$/g, "\\$")}\\b`, "g");
    if ((own.match(word) ?? []).length > 1) continue;                 // 자기 파일 안에서 쓴다
    let used = false;
    for (const [g, s] of code) if (g !== f && word.test(s)) { used = true; break; }
    if (!used) unused.push(`${f} · ${name}`);
  }
}
check("④-안-쓰는-export", unused, "지우거나 export 를 뗀다");

/* ── ⑤ 이름 ───────────────────────────────────────────────────── */
const names = [];
for (const f of SRC.filter((f) => /^(lib|components|styles|scripts)\//.test(f))) {
  const parts = f.split("/");
  for (const d of parts.slice(0, -1)) if (!/^[a-z][a-z0-9-]*$/.test(d)) names.push(`${f} — 폴더 이름 「${d}」는 소문자-줄표`);
  const b = parts.at(-1);
  if (f.startsWith("components/") && b.endsWith(".tsx")) { if (!/^([A-Z][A-Za-z0-9]*|[a-z][a-z0-9-]*)\.tsx$/.test(b)) names.push(f); }
  else if (!/^[a-z][a-z0-9-]*(\.d)?\.(ts|mjs|css|sql)$/.test(b) && !/^\d{2}_[a-z0-9_A-Z]+\.sql$/.test(b)) names.push(`${f} — 파일 이름은 소문자-줄표`);
}
check("⑤-이름", [...new Set(names)]);

/* ── ⑥ 가져오기 꼴 ─────────────────────────────────────────────── */
const style = [];
for (const f of SRC.filter((f) => /^(lib|components|app)\/.*\.tsx?$/.test(f))) {
  for (const m of text.get(f).matchAll(IMPORT)) {
    const spec = m[1];
    if (f.startsWith("lib/") && spec.startsWith("@/")) style.push(`${f} — "${spec}" · lib 안은 상대 경로`);
    if (!f.startsWith("lib/") && spec.startsWith("../") && !/\/_[\w-]+$/.test(spec)) style.push(`${f} — "${spec}" · 다른 폴더는 @/`);
  }
}
check("⑥-가져오기-꼴", style);

/* ── ⑦ 검사가 살아 있다 ─────────────────────────────────────────── */
const self = [];
if (SRC.length < 200) self.push(`훑은 파일 ${SRC.length}개 — 너무 적다(미측정)`);
if (exported < 100) self.push(`export ${exported}개 — 너무 적다(미측정)`);
if (seen.size < 100) self.push(`닿은 파일 ${seen.size}개 — 너무 적다(미측정)`);
check("⑦-검사가-살아있다", self, `파일 ${SRC.length} · 닿은 ${seen.size} · export ${exported}`);

const pass = results.filter((r) => !r.bad.length).length;
console.log(`${pass}/${results.length} 통과`);
process.exit(pass === results.length ? 0 : 1);
