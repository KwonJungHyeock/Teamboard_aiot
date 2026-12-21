// 현황(오늘) 숫자 — 인사이트 첫 화면(/v3/now). 정의는 metric-catalog.ts 의 today_* · in_class · revenue_month · convert_cand.
//   두 갈래로 센다.
//   · daily: 새벽 묶음뿐일 때 — 「어제 하루」(받은 날의 전날, 서울)를 정직하게 어제로 보인다.
//            수업 중은 「받을 때 열려 있던 수업」(수집 extra.quality.openSessions) 숫자만, 반 목록은 어제 수업한 반.
//   · live : 10분 묶음(LiveBundle)이 왔을 때 — 오늘 0시부터 가입 · 지금 열린 수업 · 오늘 결제.
//   매출 · 전환 후보 · 만료 · 미접속은 두 갈래 모두 새벽 묶음(compute 와 같은 식)으로 센다.
import { compute, isSale, priceOf, type CalcInput } from "./calc";
import { isInternal, isPaid, passLive, passState, seoulDate, type PfUser } from "./words";

const DAY = 86_400_000, HOUR = 3_600_000;
/** 「지금 수업 중」 — 시작하고 이만큼 안이면서 종료가 없는 수업(metric-catalog in_class) */
const OPEN_CUT = 3 * HOUR;

/** 10분 묶음 — 플랫폼 쪽 수집기가 보낸다(받기 · 꺼내기: live.ts, 주소: /api/ed/platform/now). 이름 · 이메일은 보내지 않는다 */
export interface LiveBundle {
  takenAt: string;
  signups: { id: number; createdAt: string; accountType: string; school: string }[];
  sessions: { classId: number | null; className: string; teacherId: number; startedAt: string; endedAt: string | null }[];
  payments: { passId: number; userId: number; amount: number; paidAt: string; refunded: boolean }[];
}

export interface NowPerson { id: number; type: string; school: string; at: string }
export interface NowClass { key: string; name: string; teacher: number; at: string }
export interface NowEvent { at: string; kind: "signup" | "class" | "sale" }
export interface NowView {
  mode: "live" | "daily";
  /** 숫자가 가리키는 서울 날짜 */
  day: string;
  /** 받은 시각 — live 는 10분 묶음, daily 는 새벽 묶음 */
  at: string;
  signups: NowPerson[];
  visitors: number | null; visitorsPrev: number | null;
  /** 지금(또는 받을 때) 열린 수업 수 · 반 목록(daily 는 그날 수업한 반) */
  open: number | null; classes: NowClass[];
  revenueMonth: number; target: number | null; pace: number;
  /** 그날 결제 — live 는 결제 기록 금액, daily 는 판매 이용권 × 가격표(추정) */
  paid: { n: number; won: number; est: boolean };
  convert: number; soon: number; soonWon: number; idle: number;
  events: NowEvent[];
  /** 그날까지 7일 방문(그림용) · 이번 달 하루씩 쌓인 매출과 그 달 날 수(그림용) */
  visits7: { d: string; v: number | null }[];
  cum: number[]; dim: number;
}

const typeOf = (u: Pick<PfUser, "accountType">) => u.accountType || "없음";

export function nowView(x: CalcInput & { takenAt: string; openSessions?: number },
  web: { d: string; visitors: number }[] | null, live: LiveBundle | null): NowView {
  const C = compute(x);
  const now = x.now;
  const people = x.users.filter((u) => !u.deletedAt && !isInternal(u, x.internal));
  const ids = new Set(people.map((u) => u.id));
  const ps = x.passes.filter((p) => ids.has(p.userId)).map((p) => ({ p, s: passState(p, now) }));

  // ── 매출로 이어지는 숫자(두 갈래 공통) ──
  const paidLive = new Set(ps.filter((q) => passLive(q.s) && isPaid(q.p)).map((q) => q.p.userId));
  const freeLive = new Set(ps.filter((q) => passLive(q.s) && !isPaid(q.p)).map((q) => q.p.userId));
  const convert = people.filter((u) => freeLive.has(u.id) && !paidLive.has(u.id) && u.sAll > 0).length;
  const soonP = ps.filter((q) => q.s === "soon");
  const soonWon = soonP.filter((q) => isSale(q.p, x.settings)).reduce((a, q) => a + priceOf(q.p, x.settings), 0);
  const idle = people.filter((u) => paidLive.has(u.id) && (!u.lastLoginAt || now - Date.parse(u.lastLoginAt) > 30 * DAY)).length;
  const money = { revenueMonth: C.revenue.month, target: C.revenue.target, pace: C.revenue.pace, convert, soon: soonP.length, soonWon, idle };

  const visit = (d: string) => web?.find((r) => r.d === d)?.visitors ?? null;
  const prevDay = (d: string) => seoulDate(Date.parse(`${d}T12:00:00+09:00`) - DAY);
  const week = (d: string) => Array.from({ length: 7 }, (_, i) => seoulDate(Date.parse(`${d}T12:00:00+09:00`) - (6 - i) * DAY)).map((k) => ({ d: k, v: visit(k) }));

  if (live) {
    const day = seoulDate(live.takenAt), t = Date.parse(live.takenAt);
    // 내부 계정(직원 · 테스트) 빼기 — 새벽 묶음에서 이미 내부로 본 번호 + 직접 표시 번호 + 테스트 학교 규칙.
    //   10분 묶음에는 이메일 · 이름이 없어서, 오늘 새로 가입한 직원 계정은 다음 새벽 묶음 전까지 고객으로 보일 수 있다.
    const staff = new Set([...x.internal.ids, ...x.users.filter((u) => isInternal(u, x.internal)).map((u) => u.id)]);
    const mine = (id: number, school = "") => !staff.has(id) && !isInternal(
      { id, school, name: "", email: "", accountType: "" } as PfUser, x.internal);
    const signups = live.signups.filter((s) => seoulDate(s.createdAt) === day && mine(s.id, s.school))
      .map((s) => ({ id: s.id, type: s.accountType || "없음", school: s.school, at: s.createdAt }));
    const sessions = live.sessions.filter((s) => mine(s.teacherId));
    const open = sessions.filter((s) => !s.endedAt && t - Date.parse(s.startedAt) <= OPEN_CUT);
    const sales = live.payments.filter((p) => !p.refunded && seoulDate(p.paidAt) === day && mine(p.userId));
    // 새벽 묶음 뒤에 들어온 결제만 이번 달 매출에 더한다(그 앞은 새벽 묶음의 이용권으로 이미 셌다). 수수료는 같은 비율로 뺀다
    const after = sales.filter((p) => Date.parse(p.paidAt) > Date.parse(x.takenAt) && seoulDate(p.paidAt).slice(0, 7) === seoulDate(x.takenAt).slice(0, 7));
    const afterNet = after.reduce((a, p) => a + p.amount, 0) * (1 - C.revenue.feeRate);
    return {
      mode: "live", day, at: live.takenAt, signups,
      visitors: visit(day), visitorsPrev: visit(prevDay(day)),
      open: open.length,
      paid: { n: sales.length, won: sales.reduce((a, p) => a + p.amount, 0), est: false },
      classes: open.map((s, i) => ({ key: `${s.classId ?? "x"}-${i}`, name: s.className, teacher: s.teacherId, at: s.startedAt })),
      ...money, revenueMonth: money.revenueMonth + afterNet,
      visits7: week(day), dim: C.revenue.dim,
      cum: C.revenue.cumulative.map((c, i, a) => (i === a.length - 1 ? c + afterNet : c)),
      events: [
        ...signups.map((s) => ({ at: s.at, kind: "signup" as const })),
        ...sessions.filter((s) => seoulDate(s.startedAt) === day).map((s) => ({ at: s.startedAt, kind: "class" as const })),
        ...sales.map((p) => ({ at: p.paidAt, kind: "sale" as const })),
      ],
    };
  }

  // ── daily: 받은 날의 전날 하루 ──
  const day = prevDay(seoulDate(x.takenAt));
  const signups = people.filter((u) => seoulDate(u.createdAt) === day)
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))
    .map((u) => ({ id: u.id, type: typeOf(u), school: u.school, at: u.createdAt }));
  const classes = x.classes.filter((c) => ids.has(c.teacherId) && c.lastSessionAt && seoulDate(c.lastSessionAt) === day)
    .sort((a, b) => Date.parse(a.lastSessionAt!) - Date.parse(b.lastSessionAt!))
    .map((c) => ({ key: String(c.id), name: c.name, teacher: c.teacherId, at: c.lastSessionAt! }));
  const sales = ps.filter((q) => isSale(q.p, x.settings) && q.p.grantedAt && seoulDate(q.p.grantedAt) === day);
  return {
    mode: "daily", day, at: x.takenAt, signups,
    visitors: visit(day), visitorsPrev: visit(prevDay(day)),
    open: x.openSessions ?? null, classes,
    paid: { n: sales.length, won: sales.reduce((a, q) => a + priceOf(q.p, x.settings), 0), est: true },
    visits7: week(day), cum: C.revenue.cumulative, dim: C.revenue.dim,
    ...money,
    events: [
      ...signups.map((s) => ({ at: s.at, kind: "signup" as const })),
      ...classes.map((c) => ({ at: c.at, kind: "class" as const })),
      ...sales.map((q) => ({ at: q.p.grantedAt!, kind: "sale" as const })),
    ],
  };
}
