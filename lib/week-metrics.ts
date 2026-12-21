// 주간 숫자 — 핵심 지표(Pulse) 첫 줄과 회의실 「지표」 한 줄이 같은 식을 쓴다.
//   북극성 v1: 최근 7일 수업 연 선생님 · 수업 수. 주별은 서울 월요일 시작, 이번 주는 지난주 같은 요일까지와 견준다.
//   정의는 lib/metric-catalog.ts.
import { weekStart } from "./metric-catalog";
import { isInternal, passState, seoulDate, type PfDay, type PfInternal, type PfPass, type PfUser } from "./platform-words";

const DAY = 86_400_000;
export interface WeekIn { takenAt: string; users: PfUser[]; passes: PfPass[]; daily: PfDay[]; internal: PfInternal }

export function weekCore(i: WeekIn) {
  const now = Date.parse(i.takenAt);
  const people = i.users.filter((u) => !u.deletedAt && !isInternal(u, i.internal));
  const ids = new Set(people.map((u) => u.id));
  const ps = i.passes.filter((p) => ids.has(p.userId)).map((p) => ({ p, s: passState(p, now) }));
  const soon = ps.filter((x) => x.s === "soon").sort((a, b) => Date.parse(a.p.expiresAt!) - Date.parse(b.p.expiresAt!));
  const before = ps.filter((x) => x.s === "before").sort((a, b) => Date.parse(a.p.activateBy!) - Date.parse(b.p.activateBy!));
  const s7 = people.filter((u) => u.s7 > 0).sort((a, b) => b.s7 - a.s7 || Date.parse(b.lastSessionAt ?? "") - Date.parse(a.lastSessionAt ?? ""));
  const s7n = s7.reduce((a, u) => a + u.s7, 0);
  // 수집한 날(새벽 4시 무렵)은 몇 시간치뿐이라 빼고, 다 찬 날만 센다
  const takenDay = seoulDate(i.takenAt);
  const fullDaily = i.daily.filter((d) => d.d < takenDay);
  const wk = new Map<string, number>();
  for (const d of fullDaily) wk.set(weekStart(d.d), (wk.get(weekStart(d.d)) ?? 0) + d.sessions);
  const weeks = Array.from(wk.keys()).sort().slice(-8);
  const today = fullDaily.length ? fullDaily[fullDaily.length - 1].d : "";
  const thisWk = today ? weekStart(today) : "";
  const dayIdx = today ? (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${thisWk}T00:00:00Z`)) / DAY : 0;
  const lastWk = thisWk ? new Date(Date.parse(`${thisWk}T00:00:00Z`) - 7 * DAY).toISOString().slice(0, 10) : "";
  const lastWkCut = lastWk ? new Date(Date.parse(`${lastWk}T00:00:00Z`) + dayIdx * DAY).toISOString().slice(0, 10) : "";
  const wtd = fullDaily.filter((d) => d.d >= thisWk).reduce((a, d) => a + d.sessions, 0);
  const lwtd = fullDaily.filter((d) => d.d >= lastWk && d.d <= lastWkCut).reduce((a, d) => a + d.sessions, 0);
  const DOW = ["월", "화", "수", "목", "금", "토", "일"][dayIdx] ?? "";
  return { now, people, ids, soon, before, s7, s7n, wk, weeks, thisWk, wtd, lwtd, DOW };
}

/** 회의실이 이 머리글로 지표 줄을 알아보고 줄바꿈해 다 보여 준다 */
export const METRIC_TAG = "지표";
/** 회의 안건에 붙일 한 줄 — 숫자만, 회의 그날 값으로 남는다 */
export function weekLine(i: WeekIn): string {
  const w = weekCore(i);
  const n = (v: number) => v.toLocaleString("ko-KR");
  const s = seoulDate(i.takenAt);
  return `${METRIC_TAG} ${s.slice(5, 7)}.${s.slice(8, 10)} · 수업 연 선생님 ${n(w.s7.length)}명 · 7일 수업 ${n(w.s7n)}회 · 이번 주 ${n(w.wtd)}회(지난주 ${n(w.lwtd)}) · 만료 임박 ${n(w.soon.length)} · 시작 전 ${n(w.before.length)}`;
}
