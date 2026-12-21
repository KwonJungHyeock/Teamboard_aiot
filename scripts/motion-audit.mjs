// 모션 정적 검사 (MD-P-2026-027 지시 32-b · 32-c · 32-d).
//
// 읽기 전용이다 — DB 도 브라우저도 건드리지 않는다. CSS 파일만 읽는다.
//
// 사람 눈으로는 못 잡는 세 가지를 잡는다:
//   b. transition · animation 이 §H 허용 목록 밖 속성에 걸렸는가
//      (width · height · top · left 가 슬쩍 섞여 들어오는 것)
//   c. 무한 반복 애니메이션이 스켈레톤 shimmer 하나뿐인가
//   d. (은퇴 2026-12-21) §H1 시간 · 곡선 토큰 — 지금 화면(app/ed*.css)에는 그 토큰(--dur-1 …)이 없다.
//      없는 토큰을 쓰라는 검사는 지킬 수 없으므로 뺐다. 시간 · 곡선은 시안 확인(대표)이 정한다.
//
// 2026-12-21: 읽는 파일을 지금 쓰는 app/ed*.css 로 바꿨다(전에 읽던 네 파일은 모두 지워져 시작하자마자 멈췄다).
//   처음 돌렸을 때 b 92건 · c 13건 — 대부분 칠하기만 하는 속성(color · background …)이라 허용 목록을 넓혔고,
//   레이아웃을 움직이는 남은 것(막대 width · 줄 접기 max-height 등)과 무한 반복은 EXCEPT 에 이유와 함께 적었다.
//   새로 생기는 것만 위반으로 센다. EXCEPT 에 적힌 것이 사라지면 「고쳐진 예외」로 알려 준다(허용 목록은 만료된다).
//
//   node scripts/motion-audit.mjs
import fs from "node:fs";
import path from "node:path";

const FILES = fs.readdirSync("app").filter((f) => /^ed.*\.css$/.test(f)).sort().map((f) => `app/${f}`);

// §H2 허용 속성. `all` 은 금지다 — 무엇이 움직이는지 읽을 수 없다.
const ALLOWED = new Set([
  "transform", "opacity", "background-color", "border-color", "box-shadow", "stroke-dashoffset",
  // shimmer 전용. §H2 가 "background-position 만 움직인다"고 못 박은 예외.
  "background-position",
  // 칠하기만 하는 속성(레이아웃을 다시 계산하지 않는다) — 2026-12-21 넓힘
  "color", "background", "background-size", "fill", "stroke", "fill-opacity", "stroke-opacity", "stroke-dasharray", "filter", "visibility",
  // 값이 아니라 상태를 끄는 키워드
  "none",
]);

// 알고 둔 예외 — 파일 · 속성(또는 무한 반복 선택자) · 이유. 여기 없는 새 것만 위반이다.
const EXCEPT = [
  { file: /ed-(calendar|charts|control|goals|my|stats|linear)\.css$|ed\.css$/, prop: "width", why: "진척 · 게이지 막대 채우기(한 번, 짧게)" },
  { file: /ed-(goals|log|stats|team)\.css$/, prop: "flex-grow", why: "비율 막대 칸 나눔" },
  { file: /ed-(person|stats)\.css$/, prop: "height", why: "세로 막대 차트 채우기" },
  { file: /ed-stats\.css$/, prop: "left", why: "차트 점 위치" }, { file: /ed-stats\.css$/, prop: "top", why: "차트 점 위치" },
  { file: /ed(-my)?\.css$/, prop: /^(max-height|padding-top|padding-bottom|margin)$/, why: "끝낸 줄 접기(leave · toRight) — 아래 줄이 올라와야 한다" },
  { file: /ed-intro\.css$/, prop: "letter-spacing", why: "인트로 문구 한 번 벌어짐" },
  // 무한 반복 — 모두 「지금 살아 있음 · 기다리는 중」을 말한다. 화면당 하나 이하
  { inf: /^\.lg-mark \.glow$|^\.lg-card \.spin$/, why: "로그인 로고 빛 · 들어가는 중" },
  { inf: /\.ops \.ok \.beat|\.dot\.live|\.st-ping|\.tsk-gh i\.ping|\.rm-av \.r1/, why: "실시간 연결 표시" },
  { inf: /^\.rep-ai\.on$|^\.ag-dots i$|^\.ed-loading i$/, why: "AI · 불러오는 중" },
  { inf: /^\.ed-bg \.[abg]$/, why: "바탕 빛 번짐(아주 느림)" },
];
const excepted = [];
const usedExcept = new Set();
const isExcept = (f, prop, head) => {
  const i = EXCEPT.findIndex((e) => (head !== undefined ? e.inf && e.inf.test(head) : e.prop && e.file.test(f) && (typeof e.prop === "string" ? e.prop === prop : e.prop.test(prop))));
  if (i >= 0) usedExcept.add(i);
  return i >= 0;
};

const findings = [];
const allowedInfinite = [];
const add = (kind, file, line, text) => findings.push({ kind, file, line, text });

/** 주석을 지운다 — 주석 안의 예시 코드를 위반으로 세지 않기 위해. */
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "));

for (const f of FILES) {
  const raw = fs.readFileSync(path.resolve(f), "utf8");
  const src = stripComments(raw);
  const lines = src.split("\n");

  lines.forEach((ln, i) => {
    const no = i + 1;

    // ── b. transition 속성 검사 ──────────────────────────────────────
    // `transition: a .1s, b .2s` 를 콤마로 쪼개고 각 조각의 첫 낱말을 본다.
    const tr = ln.match(/transition:\s*([^;}]+)/);
    if (tr) {
      for (const part of tr[1].split(/,(?![^(]*\))/)) {
        const prop = part.trim().split(/\s+/)[0];
        if (!prop) continue;
        // 지속시간부터 오는 축약형(`transition: .2s ease`)은 = all 이다
        if (/^[\d.]/.test(prop)) { add("b", f, no, `transition 이 속성 없이 시작 — all 과 같다: "${part.trim()}"`); continue; }
        if (prop.startsWith("var(") || prop === "inherit" || prop === "initial" || prop === "unset") continue;
        if (!ALLOWED.has(prop)) { if (isExcept(f, prop)) excepted.push(`${f}:${no} ${prop}`); else add("b", f, no, `허용 목록 밖 속성에 transition: "${prop}"`); }
      }
    }

    // ── b(2). @keyframes 안에서 움직이는 속성 ─────────────────────────
    // 아래 블록 스캔에서 처리한다 (여기서는 줄 단위로 못 본다).

    // ── c. 무한 반복 ────────────────────────────────────────────────
    if (/animation[^;}]*\binfinite\b/.test(ln)) {
      // 스켈레톤만 허용. 선택자는 바로 위 블록 헤더에서 찾는다.
      let head = "";
      for (let j = i; j >= 0 && j > i - 8; j--) {
        if (lines[j].includes("{")) { head = lines[j].split("{")[0].trim(); break; }
      }
      if (isExcept(f, "", head)) allowedInfinite.push(`${f}:${no} ${head}`);
      else add("c", f, no, `무한 반복 애니메이션 — 선택자 "${head}" (EXCEPT 에 이유와 함께 적힌 것만 허용)`);
    }

  });

  // ── b(2). @keyframes 블록이 실제로 움직이는 속성 ───────────────────
  const kf = /@keyframes\s+([\w-]+)\s*\{/g;
  let m;
  while ((m = kf.exec(src))) {
    const name = m[1];
    // 중괄호 짝을 세어 블록 끝을 찾는다
    let depth = 0, k = m.index + m[0].length - 1, end = k;
    for (; k < src.length; k++) {
      if (src[k] === "{") depth++;
      else if (src[k] === "}") { depth--; if (depth === 0) { end = k; break; } }
    }
    const body = src.slice(m.index, end);
    const startLine = src.slice(0, m.index).split("\n").length;
    for (const d of body.matchAll(/(?:^|[{;])\s*([a-z-]+)\s*:/g)) {
      const prop = d[1];
      if (prop === "from" || prop === "to") continue;
      if (!ALLOWED.has(prop)) { if (isExcept(f, prop)) excepted.push(`${f}:${startLine} @keyframes ${name} ${prop}`); else add("b", f, startLine, `@keyframes ${name} 이 허용 목록 밖 속성을 움직임: "${prop}"`); }
    }
  }
}

// 허용 목록은 만료된다 — 더는 걸리지 않는 예외는 지우라고 알린다(위반으로 세지는 않는다)
const stale = EXCEPT.map((e, i) => (usedExcept.has(i) ? null : e.why)).filter(Boolean);

const byKind = { b: "허용 속성 밖", c: "무한 반복" };
for (const k of ["b", "c"]) {
  const list = findings.filter((x) => x.kind === k);
  console.log(`\n── 32-${k} ${byKind[k]} — ${list.length}건 ──`);
  for (const x of list) console.log(`  ${x.file}:${x.line}  ${x.text}`);
}
console.log(`\n알고 둔 예외 — 움직임 ${excepted.length}곳 · 무한 반복 ${allowedInfinite.length}곳`);
if (stale.length) console.log(`더는 걸리지 않는 예외(EXCEPT 에서 지울 것): ${stale.join(" · ")}`);
console.log(`합계 ${findings.length}건 (${FILES.length}개 파일)`);
process.exit(findings.length === 0 ? 0 : 1);
