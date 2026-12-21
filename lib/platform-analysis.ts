// 고객 분석 — 유입 · 수업 · 콘텐츠 · 비용·매출 네 구간의 숫자를 한 번에 계산한다(화면은 그리기만).
//   핵심 지표: 이번 주 수업 연 선생님(최근 7일 수업 1회 이상인 회원).
//   지난주 대비는 숫자로 확실히 알 수 있는 것만(7 · 14일 합계, 가입일) — 어림한 값에는 붙이지 않는다.
import type { Calc } from "./platform-calc";
import { mapModel, type MapModel } from "./platform-map";
import { runModel, type RunModel } from "./platform-run";
import { isInternal, type PfActivity, type PfClass, type PfDay, type PfInternal, type PfKit, type PfPass, type PfUser } from "./platform-words";

const DAY = 86_400_000;
export type ATone = "good" | "mid" | "bad" | "none";
export interface ADelta { text: string; tone: ATone }
export interface WebIn { v7: number | null; p7: number | null; refs: { k: string; visitors: number }[] }

const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
const md = (ms: number) => { const s = new Date(ms + 9 * 3_600_000).toISOString(); return `${s.slice(5, 7)}.${s.slice(8, 10)}`; };
/** 증감 표 — 위가 좋은 숫자(up) / 아래가 좋은 숫자(down). 0 이면 표를 달지 않는다 */
export function delta(now: number, prev: number, unit = "", better: "up" | "down" = "up"): ADelta | undefined {
  const d = Math.round(now - prev);
  if (!d) return undefined;
  const good = better === "up" ? d > 0 : d < 0;
  // 잡음 규칙: 사람 수 ±1 은 좋다 · 나쁘다 색을 달지 않는다
  const noise = (unit === "" || unit === "명") && Math.abs(d) <= 1;
  return { text: `${d > 0 ? "▲" : "▼"}${Math.abs(d).toLocaleString("ko-KR")}${unit}`, tone: noise ? "none" : good ? "good" : "bad" };
}
/** 잡음 규칙(lib/metric-catalog.ts) — 분모 30 미만이면 비율 대신 건수, 30~100 이면 비율과 건수를 같이 */
export const SMALL_N = 30;
export function share(a: number | null, b: number | null, who = "명"): { value: string; unit: string; base: string; small: boolean } {
  if (a === null || !b) return { value: "–", unit: "", base: "", small: true };
  if (b < SMALL_N) return { value: String(a), unit: `/ ${b}${who}`, base: `${SMALL_N}${who} 미만이라 건수로`, small: true };
  return { value: String(Math.round((a / b) * 100)), unit: "%", base: `${b}${who} 중 ${a}${who}`, small: false };
}
/** 들어온 곳 이름 — 주소를 사람 말로 */
export function refName(host: string): string {
  const h = host.toLowerCase();
  if (!h) return "직접 입력 · 북마크";
  if (h === "others") return "기타";
  if (h.includes("eduino")) return "에듀이노 사이트";
  if (h.includes("google")) return "구글";
  if (h.includes("naver")) return "네이버";
  if (h.includes("daum") || h.includes("kakao")) return "다음 · 카카오";
  if (h.includes("instagram")) return "인스타그램";
  if (h.includes("facebook")) return "페이스북";
  if (h.includes("youtube")) return "유튜브";
  if (h.includes("blog")) return "블로그";
  return h.replace(/^www\./, "");
}

/** 지난 n주(오늘 포함 7일 단위) — 이름은 그 주 첫날 */
function weeks(now: number, n: number) {
  return Array.from({ length: n }, (_, i) => {
    const end = now - (n - 1 - i) * 7 * DAY, start = end - 7 * DAY;
    return { start, end, label: md(start + DAY) };
  });
}

export interface AnalysisInput {
  now: number; users: PfUser[]; passes: PfPass[]; classes: PfClass[]; kits: PfKit[]; daily: PfDay[];
  internal: PfInternal; activity?: PfActivity[] | null; C: Calc; web: WebIn | null; overrides?: Record<string, string>;
}

export function analysisModel(x: AnalysisInput) {
  const { now, C } = x;
  const people = x.users.filter((u) => !u.deletedAt && !isInternal(u, x.internal));
  const ids = new Set(people.map((u) => u.id));
  const W = weeks(now, 8);

  // ── ① 유입 ──
  const born = (u: PfUser, a: number, b: number) => { const t = Date.parse(u.createdAt); return t > now - a * DAY && t <= now - b * DAY; };
  const signups7 = people.filter((u) => born(u, 7, 0)).length, signupsPrev = people.filter((u) => born(u, 14, 7)).length;
  const signupWeeks = W.map((w) => people.filter((u) => { const t = Date.parse(u.createdAt); return t > w.start && t <= w.end; }).length);
  const new30 = people.filter((u) => born(u, 30, 0));
  const passIds = new Set(x.passes.filter((p) => ids.has(p.userId)).map((p) => p.userId));
  const new30Pass = new30.filter((u) => passIds.has(u.id)).length;
  const visit = x.web?.v7 ?? null, visitPrev = x.web?.p7 ?? null;
  const conv = visit ? (signups7 / visit) * 100 : null, convPrev = visitPrev ? (signupsPrev / visitPrev) * 100 : null;
  const refs = (() => {
    const m = new Map<string, number>();
    for (const r of x.web?.refs ?? []) m.set(refName(r.k), (m.get(refName(r.k)) ?? 0) + r.visitors);
    return Array.from(m.entries()).map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
  })();

  // ── ② 수업 ──
  const run: RunModel = runModel({ users: x.users, passes: x.passes, classes: x.classes, internal: x.internal, activity: x.activity, now });
  const week = people.filter((u) => u.s7 > 0).length, weekPrev = people.filter((u) => u.s14 - u.s7 > 0).length;
  const live = run.steps.filter((s) => s.n !== null && s.key !== "signup");
  const monthOf = (u: PfUser) => { const d = new Date(Date.parse(u.createdAt) + 9 * 3_600_000); return { k: d.getUTCFullYear() * 100 + d.getUTCMonth(), label: `${d.getUTCMonth() + 1}월 가입` }; };
  const cohorts = (() => {
    const by = new Map<number, { label: string; us: PfUser[] }>();
    for (const u of people) { const m = monthOf(u); const g = by.get(m.k) ?? { label: m.label, us: [] }; g.us.push(u); by.set(m.k, g); }
    return Array.from(by.entries()).sort((a, b) => a[0] - b[0]).slice(-6).map(([, g]) => {
      const m = runModel({ users: g.us, passes: x.passes, classes: x.classes, internal: x.internal, activity: x.activity, now });
      return { label: g.label, base: m.steps[0].n ?? 0, vals: live.map((s) => m.steps.find((q) => q.key === s.key)!.n) };
    });
  })();

  // ── ③ 콘텐츠 ──
  const map: MapModel = mapModel({ classes: x.classes, kits: x.kits, passes: x.passes, memberSchools: people.map((u) => u.school), customerIds: ids, now, focusKit: null, focusRegion: null, overrides: x.overrides });
  const myClasses = x.classes.filter((c) => !c.archivedAt && ids.has(c.teacherId));
  const prog = x.kits.map((k) => {
    const cs = myClasses.filter((c) => c.kitId === k.id);
    const sel = cs.reduce((a, c) => a + c.chSel, 0), done = cs.reduce((a, c) => a + Math.min(c.chDone, c.chSel), 0);
    return { id: k.id, name: k.name, sel, done, pc: pct(done, sel) };
  }).filter((p) => p.sel > 0);
  const chSel = prog.reduce((a, p) => a + p.sel, 0), chDone = prog.reduce((a, p) => a + p.done, 0);
  const hot = [...map.kits].filter((k) => k.s30 >= 5).sort((a, b) => b.index - a.index)[0] ?? null;
  const idle = [...map.kits].filter((k) => k.holders >= 5).sort((a, b) => a.s7 / a.holders - b.s7 / b.holders)[0] ?? null;

  // ── ④ 비용 · 매출 ── 주 비용은 한 달 운영비를 7일 몫으로 나눈 어림(주마다 같은 값)
  const sessWeeks = W.map((w) => x.daily.filter((d) => { const t = Date.parse(`${d.d}T12:00:00+09:00`); return t > w.start && t <= w.end; }).reduce((a, d) => a + d.sessions, 0));
  const weekCost = (C.cost.month / 30) * 7;
  const perSessWeeks = sessWeeks.map((n) => (n ? Math.round(weekCost / n) : 0));
  const perNow = perSessWeeks[7], perPrev = perSessWeeks[6];

  return {
    weeks: W.map((w) => w.label),
    in: { signups7, signupsPrev, signupWeeks, visit, conv, convPrev, new30: new30.length, new30Pass, refs },
    run: { model: run, week, weekPrev, live, cohorts, people: people.length },
    content: { map, prog, chSel, chDone, pc: pct(chDone, chSel), hot, idle, used7: map.kits.filter((k) => k.s7 > 0).length, kitsAll: x.kits.filter((k) => k.published).length || x.kits.length },
    money: { sessWeeks, perSessWeeks, perNow, perPrev, weekCost, month: C.cost.month, perSession: C.cost.perSession, fixed: C.cost.fixedAll, variable: C.cost.variableAll, r30: C.revenue.r30, sales30: C.revenue.sales30, ratio: C.gauges.costRatio, contents: C.contents },
  };
}
export type Analysis = ReturnType<typeof analysisModel>;
