// 「뻔한 박스 · 글 많음 · 박스 색 띠」 검사 (§G 2026-12-16) — 화면을 실제로 열어 잰다. 로컬 DB 전용.
//
//   node scripts/screen/look-audit.mjs /v3/pulse /v3/platform        (BASE 기본 http://127.0.0.1:3000)
//
//   ① 색 띠   카드 · 패널 · 배너 · 행의 한 변에만 2px 이상 색 선(테두리 또는 inset 그림자)이 있다
//   ② 상자 안 상자   바탕 · 둥근 모서리 · 그림자(또는 테두리)를 가진 상자 안에 또 그런 상자(120×48 이상)
//   ④ 상자 줄   같은 크기 상자 3개 이상이 나란히(숫자 카드 줄 · 카드 목록) — 숫자는 상자 없이, 목록은 선으로
//   ③ 글 많음   섹션 제목 옆 설명 20자 초과 · 한 덩어리에 30자 넘는 문장이 2개 이상
//   사진 · 얼굴 그림(<figure data-figure>)은 상자로 세지 않는다 — 그림 위 글은 이름 · 직책 한 줄까지만, 나머지는 그림 밖
//   사람이 쓴 내용(업무 제목 · 문서 이름 등)은 우리 글이 아니라 세지 않는다 — 그 묶음에 data-user-text 를 단다(설명 · 안내 글에는 달지 않는다)
//   ①②③ 모두 0건이어야 통과. 시안 · 새 화면은 보내기 전에 돌린다.
import { chromium } from "playwright";
import { createHmac } from "node:crypto";
import pg from "pg";
import { requireLocalDb } from "../lib/local-only.mjs";

requireLocalDb("look-audit.mjs");
const BASE = process.env.BASE ?? "http://127.0.0.1:3000";
const S = process.env.AUTH_SECRET;
if (!S) { console.error("AUTH_SECRET 필요"); process.exit(1); }
const paths = process.argv.slice(2);
if (!paths.length) { console.error("검사할 주소를 하나 이상 적는다 — 예: /v3/pulse"); process.exit(1); }
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const lead = (await pool.query(`SELECT a.actor_id id, a.role, a.admin_grant FROM account a JOIN actor ac ON ac.id = a.actor_id
  WHERE ac.is_active AND (a.role IN ('admin','lead') OR a.admin_grant) ORDER BY a.actor_id LIMIT 1`)).rows[0];
await pool.end();
const p0 = Buffer.from(JSON.stringify({ id: lead.id, actorId: lead.id, name: "검사", role: lead.role, adminGrant: !!lead.admin_grant, email: "x@x", exp: Math.floor(Date.now() / 1000) + 3600 })).toString("base64url");
const tok = `${p0}.${createHmac("sha256", S).update(p0).digest("base64url")}`;

const browser = await chromium.launch({ executablePath: process.env.CHROME ?? "/opt/pw-browsers/chromium", args: ["--no-sandbox"] });
let total = 0;
for (const path of paths) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addCookies([{ name: "tb_session", value: tok, domain: new URL(BASE).hostname, path: "/" }]);
  const page = await ctx.newPage();
  await page.goto(BASE + path, { waitUntil: "networkidle", timeout: 300000 });
  await page.waitForTimeout(1500);
  const found = await page.evaluate(() => {
    const out = [];
    const name = (el) => `${el.tagName.toLowerCase()}${el.id ? "#" + el.id : ""}${[...el.classList].slice(0, 3).map((c) => "." + c).join("")}`;
    const vis = (el) => { const d = el.closest("details:not([open])"); if (d && !el.closest("summary")) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden"; };
    const neutral = (c) => { const m = c.match(/[\d.]+/g); if (!m) return true; const [r, g, b, a = 1] = m.map(Number); return +a === 0 || (Math.max(r, g, b) - Math.min(r, g, b) < 18); };
    const isBox = (el) => {
      const cs = getComputedStyle(el), r = el.getBoundingClientRect();
      if (r.width < 120 || r.height < 48 || r.height > 900) return false;
      if (["INPUT", "TEXTAREA", "SELECT", "svg", "IMG"].includes(el.tagName)) return false;
      // 사진 · 얼굴 그림(프로필 갤러리의 얼굴)은 그림이지 상자가 아니다 — 글은 그 밖에 둬야 한다
      if (el.closest("[data-figure]")) return false;
      const bg = cs.backgroundColor !== "rgba(0, 0, 0, 0)" || cs.backgroundImage !== "none";
      const edge = cs.boxShadow !== "none" || parseFloat(cs.borderTopWidth) > 0;
      return bg && edge && parseFloat(cs.borderTopLeftRadius) >= 6;
    };
    const all = [...document.querySelectorAll("main *, .ed-page *")].filter(vis);
    for (const el of all) {
      const cs = getComputedStyle(el);
      // ① 한 변 색 띠 — 테두리
      const w = ["Top", "Right", "Bottom", "Left"].map((s) => [s, parseFloat(cs[`border${s}Width`]), cs[`border${s}Color`], cs[`border${s}Style`]]);
      const thick = w.filter(([, n, c, st]) => n >= 2 && st !== "none" && !neutral(c));
      if (thick.length && thick.length < 4 && el.getBoundingClientRect().height >= 24) out.push(["색 띠", name(el), `border-${thick.map((t) => t[0].toLowerCase()).join("/")}`]);
      // ① 한 변 색 띠 — inset 그림자(한 축만 2px 이상, 번짐 0)
      if (cs.boxShadow !== "none") for (const sh of cs.boxShadow.split(/,(?![^(]*\))/)) {
        if (!/inset/.test(sh)) continue;
        const col = (sh.match(/rgba?\([^)]*\)/) || ["rgb(0,0,0)"])[0];
        const nums = sh.replace(/rgba?\([^)]*\)/, "").match(/-?[\d.]+px/g)?.map(parseFloat) ?? [];
        const [x = 0, y = 0, blur = 0, spread = 0] = nums;
        if (blur === 0 && spread === 0 && ((Math.abs(x) >= 2) !== (Math.abs(y) >= 2)) && !neutral(col)) out.push(["색 띠", name(el), `inset ${x}px ${y}px`]);
      }
    }
    // ② 상자 안 상자
    const boxes = all.filter(isBox);
    for (const b of boxes) { let p = b.parentElement; while (p && p !== document.body) { if (boxes.includes(p)) { out.push(["상자 안 상자", name(b), `안: ${name(p)}`]); break; } p = p.parentElement; } }
    // ④ 상자 줄 — 한 부모 아래 같은 크기 상자 3개 이상
    const byParent = new Map();
    for (const b of boxes) { if (b.getBoundingClientRect().height > 180) continue; const k = b.parentElement; byParent.set(k, [...(byParent.get(k) ?? []), b]); }
    for (const [par, bs] of byParent) {
      if (bs.length < 3) continue;
      const ws = bs.map((b) => Math.round(b.getBoundingClientRect().width)), hs = bs.map((b) => Math.round(b.getBoundingClientRect().height));
      const same = ws.filter((w) => Math.abs(w - ws[0]) <= 4).length >= 3 || hs.filter((h) => Math.abs(h - hs[0]) <= 4).length >= 3;
      if (same && !par.classList.contains("lw-grid")) out.push(["상자 줄", name(par), `같은 상자 ${bs.length}개`]);
    }
    // ④-2 키 큰 카드(181~320px)도 한 줄에 같은 크기로 3개 이상 나란하면 카드 줄(게이지 카드 줄 등)
    const tall = new Map();
    for (const b of boxes) { const r = b.getBoundingClientRect(); if (r.height <= 180 || r.height > 320) continue; const k = b.parentElement; tall.set(k, [...(tall.get(k) ?? []), r]); }
    for (const [par, rs] of tall) {
      if (par.classList.contains("lw-grid")) continue;
      const row = rs.filter((r) => Math.abs(r.top - rs[0].top) <= 4 && Math.abs(r.width - rs[0].width) <= 4);
      if (row.length >= 3) out.push(["상자 줄", name(par), `키 큰 같은 상자 ${row.length}개`]);
    }
    // ③ 글 많음
    for (const s of document.querySelectorAll("h2 small, h3 small, .sub-desc")) { const t = (s.innerText ?? s.textContent).trim(); if (t.length > 20) out.push(["글 많음", name(s), `제목 설명 ${t.length}자: ${t.slice(0, 24)}…`]); }
    for (const sec of document.querySelectorAll("section, .lw, header")) {
      const long = [];
      const walk = document.createTreeWalker(sec, NodeFilter.SHOW_ELEMENT);
      for (let n = walk.currentNode; n; n = walk.nextNode()) {
        if (!vis(n) || n.children.length > 3 || n.closest("[data-user-text], select")) continue;
        const t = (n.innerText ?? n.textContent).replace(/\s+/g, " ").trim();
        if (t.length > 30 && /[가-힣]{2,}.*[가-힣]{2,}/.test(t) && !n.closest("svg") && !n.querySelector("p, li, div, tr, td, th, dt, dd, svg, select")) long.push(t);
      }
      if (long.length >= 2) out.push(["글 많음", name(sec), `긴 문장 ${long.length}개: ${long[0].slice(0, 24)}…`]);
    }
    return out;
  });
  const uniq = [...new Map(found.map((f) => [f.join("|"), f])).values()];
  total += uniq.length;
  console.log(`\n${path} — ${uniq.length ? `${uniq.length}건` : "통과"}`);
  for (const [k, el, d] of uniq) console.log(`  ${k.padEnd(6)} ${el}  ${d}`);
  await ctx.close();
}
await browser.close();
console.log(`\n합계 ${total}건`);
process.exit(total ? 1 : 0);
