// 회원 단가 · 가격 분석 — 「회원 1명이 한 달에 얼마를 쓰게 하나」와 「지금 가격이 맞나」.
//   기본 숫자는 lib/platform-calc.ts 의 compute() 결과를 그대로 받아 쓴다(같은 비용 · 같은 고객 기준).
//   단위: 원 / 월. 「활성」= 30일 안에 들어온 고객.
import type { Calc, CalcInput, Settings } from "./platform-calc";
import { isInternal, typeLabel, type PfUser } from "./platform-words";

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const DAY = 86_400_000;

export interface Capacity { activeLimit: number; stepUSD: number }
export const DEFAULT_CAPACITY: Capacity = { activeLimit: 500, stepUSD: 30 };

/** 활성 회원이 n 명일 때 한 달 비용 — 고정비 + 변동비(회원 수에 비례) + 서버 증설 계단 */
export function costAt(n: number, base: { fixed: number; variablePerActive: number; fx: number }, cap: Capacity): number {
  const steps = cap.activeLimit > 0 ? Math.max(0, Math.ceil(n / cap.activeLimit) - 1) : 0;
  return base.fixed + base.variablePerActive * n + steps * cap.stepUSD * base.fx;
}

export function computeUnit(x: CalcInput, C: Calc, web: { name: string; v30?: { visitors: number; pageviews: number } }[]) {
  const S = x.settings as Settings & { capacity?: Capacity };
  const fx = S.fx || 1400;
  const feeRate = C.revenue.feeRate;
  const cap = { ...DEFAULT_CAPACITY, ...(S.capacity ?? {}) };
  const now = x.now;
  const people = x.users.filter((u) => !u.deletedAt && !isInternal(u, x.internal));
  const seen = (u: PfUser) => !!u.lastLoginAt && now - Date.parse(u.lastLoginAt) <= 30 * DAY;
  const active = people.filter(seen);
  const A = Math.max(1, active.length);

  // ── 회원 1명당 (활성 기준, 한 달) ──
  const fixed = C.cost.fixedAll, variable = C.cost.variableAll;
  const variablePerActive = variable / A;
  const perActive = (fixed + variable) / A;
  const front = web.find((w) => w.name === "eduino-aiot-frontend");
  const pageviews = front?.v30?.pageviews ?? 0, visitors = front?.v30?.visitors ?? 0;
  const teachers = people.filter((u) => u.s30 > 0);
  const lessonMin = C.minutes30 / Math.max(1, teachers.length);
  const contentCost = sum(C.contents.map((c) => c.total));
  const perMember = {
    total: perActive, fixed: fixed / A, variable: variablePerActive,
    pageviews: pageviews / A, visits: visitors / A,
    sessions: C.sessions30 / A, lessonMinPerTeacher: lessonMin,
    contentCost: contentCost / A, perSession: C.sessions30 ? (fixed + variable) / C.sessions30 : 0,
  };

  // ── 가입 유형별 — 비용은 로그인 · 수업 비중을 반씩 섞어 나눈다 ──
  const types = Array.from(new Set(people.map((u) => u.accountType || "")));
  const L = Math.max(1, sum(people.map((u) => u.logins30))), Ss = Math.max(1, sum(people.map((u) => u.s30)));
  const segments = types.map((t) => {
    const g = people.filter((u) => (u.accountType || "") === t);
    const act = g.filter(seen).length;
    const logins = sum(g.map((u) => u.logins30)), sessions = sum(g.map((u) => u.s30));
    const share = 0.5 * (logins / L) + 0.5 * (sessions / Ss);
    const cost = (fixed + variable) * share;
    return { type: t, label: typeLabel(t), members: g.length, active: act, activeRate: g.length ? act / g.length : 0,
      logins, sessions, share, cost, perActive: act ? cost / act : 0, sessionsPerActive: act ? sessions / act : 0 };
  }).sort((a, b) => b.members - a.members);

  // ── 가격 적정성 — 가격표의 유료 줄마다 ──
  const rows = (S.priceRows ?? []).filter((r) => !r.free && r.price > 0 && r.months > 0);
  const targetMargin = Math.max(0, 1 - (S.targets?.costRatio?.[0] ?? 0.5)); // 원가율 「좋음」 기준 = 목표 마진의 반대
  const pricing = rows.map((r) => {
    const monthly = r.price / r.months, net = monthly * (1 - feeRate);
    const contribution = net - variablePerActive;               // 이 이용권 하나가 고정비를 메우는 몫
    const margin = net > 0 ? (net - perActive) / net : -1;       // 비용을 다 나눴을 때 남는 비율
    const breakEven = contribution > 0 ? Math.ceil(fixed / contribution) : null;
    const minPrice = (perActive / ((1 - targetMargin) * (1 - feeRate))) * r.months;
    return { name: r.name, months: r.months, capacity: r.capacity, price: r.price, monthly, perStudent: monthly / Math.max(1, r.capacity),
      net, contribution, margin, breakEven, minPrice };
  });

  return { active: active.length, members: people.length, perMember, segments, pricing, targetMargin, cap,
    base: { fixed, variablePerActive, fx }, feeRate };
}
export type Unit = ReturnType<typeof computeUnit>;

/** 시나리오 — 활성 회원 · 유료 비율 · 평균 월 이용권 값으로 한 달 손익 */
export function scenario(u: Unit, active: number, paidRate: number, avgMonthly: number) {
  const cost = costAt(active, u.base, u.cap);
  const revenue = active * paidRate * avgMonthly * (1 - u.feeRate);
  return { cost, revenue, profit: revenue - cost };
}
