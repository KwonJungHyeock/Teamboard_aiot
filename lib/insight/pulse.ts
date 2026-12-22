// 요약 · 오늘의 팀 목표 — 「그래서 오늘 뭘 하면 되나」를 쉬운 말로.
//   결론 문장 · 월 목표 진행(페이스) · 오늘 할 몫 · 연락 미션 연속 기록 · 배지 · 오늘 연락할 회원
//   숫자 기준은 lib/insight/calc.ts 의 compute() 와 같다(내부 계정 제외).
import type { Calc, CalcInput } from "./calc";
import { DEFAULT_TARGETS, isSale } from "./calc";
import { inLast7, isInternal, isPaid, maskEmail, passLive, pfLabel, passState, seoulDate, typeLabel, type PfUser } from "./words";

const DAY = 86_400_000;
const won = (v: number) => `${Math.round(v).toLocaleString("ko-KR")}원`;

export interface ContactStats {
  days: { d: string; n: number }[]; last: { pid: number; kind: string; result: string; at: string; who: string }[]; week: { who: string; n: number }[];
  /** 회원마다 마지막 「예산 시즌」 연락 — 다른 종류 연락에 덮이지 않게 따로, 시즌(92일)보다 길게 120일 */
  budget?: { pid: number; result: string; at: string }[];
}
export type ActKind = "expiring" | "budget" | "convert" | "unstarted" | "idle_paid" | "new";
export const ACT_LABEL: Record<ActKind, { title: string; why: string; say: string }> = {
  expiring: { title: "만료 임박", why: "이용권이 2주 안에 끝나요", say: "연장 · 다음 이용권 안내" },
  budget: { title: "예산 시즌", why: "새 학년(3월) 전에 이용권이 끝나요, 학교가 내년 예산을 정하는 때(11월~1월)", say: "다음 학년도 예산 반영 · 학교 견적 안내" },
  convert: { title: "유료 전환 후보", why: "무료권으로 수업을 해 봤고 유료 이용권이 없어요", say: "유료 이용권 · 학교 견적 안내" },
  unstarted: { title: "무료권 시작 안 함", why: "무료권을 받고 아직 「사용」을 안 눌렀어요", say: "시작 방법 · 첫 수업 도움" },
  idle_paid: { title: "유료인데 한 달째 미접속", why: "돈을 냈는데 안 쓰고 있어요 (이탈 위험)", say: "안부 · 사용 도움" },
  new: { title: "새로 가입", why: "최근 3일 안에 가입했어요", say: "환영 · 무료권 안내" },
};
const SCHOOL_TYPES = new Set(["teacher", "instructor", "public_org"]);
/** idle: 30일 넘게 로그인 없음(만료 임박에서 「그중 미접속」으로 따로 센다) */
export interface Act { pid: number; kind: ActKind; name: string; sub: string; email: string; due: string; idle?: boolean; last?: ContactStats["last"][number] }

export interface Goal { key: string; label: string; unit: string; done: number; goal: number; pace: number; todayNeed: number; today: number; ahead: boolean; money?: boolean }

export function computePulse(x: CalcInput, C: Calc, cs: ContactStats | null) {
  const now = x.now, S = x.settings, T = { ...DEFAULT_TARGETS, ...(S.targets ?? {}) };
  const today = seoulDate(now), monthStart = `${today.slice(0, 7)}-01`;
  const day = Number(today.slice(8, 10));
  const dim = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)), 0)).getUTCDate();
  const left = dim - day + 1;
  const people = x.users.filter((u) => !u.deletedAt && !isInternal(u, x.internal));
  const ids = new Set(people.map((u) => u.id));
  const byId = new Map(people.map((u) => [u.id, u]));
  const passes = x.passes.filter((p) => ids.has(p.userId)).map((p) => ({ p, s: passState(p, now) }));
  const inMonth = (iso: string | null) => !!iso && seoulDate(iso) >= monthStart;
  const isToday = (iso: string | null) => !!iso && seoulDate(iso) === today;

  // ── 월 목표 ──
  const mk = (key: string, label: string, unit: string, goal: number | null | undefined, done: number, todayDone: number, money = false): Goal | null => {
    if (!goal) return null;
    const pace = (goal * day) / dim;
    return { key, label, unit, done, goal, pace, today: todayDone, todayNeed: Math.max(0, (goal - (done - todayDone)) / left), ahead: done >= pace, money };
  };
  const signups = people.filter((u) => inMonth(u.createdAt));
  const starts = passes.filter((q) => inMonth(q.p.startsAt));
  const paidNew = passes.filter((q) => (isPaid(q.p) || isSale(q.p, S)) && inMonth(q.p.grantedAt));
  const goals = [
    mk("signups", "새 가입", "명", T.signupsMonthly, signups.length, signups.filter((u) => isToday(u.createdAt)).length),
    mk("starts", "무료권 시작", "명", T.activationsMonthly, starts.length, starts.filter((q) => isToday(q.p.startsAt)).length),
    mk("paid", "새 유료 이용권", "건", T.paidMonthly, paidNew.length, paidNew.filter((q) => isToday(q.p.grantedAt)).length),
    mk("revenue", "매출", "원", T.revenueMonthly, C.revenue.month, C.revenue.cumulative.length > 1 ? C.revenue.cumulative[C.revenue.cumulative.length - 1] - C.revenue.cumulative[C.revenue.cumulative.length - 2] : C.revenue.month, true),
  ].filter(Boolean) as Goal[];

  // ── 연락 미션 · 연속 기록 ──
  const mission = T.missionDaily ?? 5;
  const dayCount = new Map((cs?.days ?? []).map((d) => [d.d, d.n]));
  const todayContacts = dayCount.get(today) ?? 0;
  let streak = 0;
  for (let k = todayContacts >= mission ? 0 : 1; k < 60; k++) {
    const d = seoulDate(now - k * DAY);
    const wd = new Date(`${d}T00:00:00Z`).getUTCDay();
    if (wd === 0 || wd === 6) { if ((dayCount.get(d) ?? 0) >= mission) streak++; continue; } // 주말은 건너뜀(했으면 더함)
    if ((dayCount.get(d) ?? 0) >= mission) streak++; else break;
  }
  const best = (() => { let b = 0, r = 0; for (let k = 59; k >= 0; k--) { const d = seoulDate(now - k * DAY); const wd = new Date(`${d}T00:00:00Z`).getUTCDay(); if ((dayCount.get(d) ?? 0) >= mission) { r++; b = Math.max(b, r); } else if (wd !== 0 && wd !== 6) r = 0; } return b; })();
  const week = Array.from({ length: 7 }, (_, k) => { const d = seoulDate(now - (6 - k) * DAY); return { d, n: dayCount.get(d) ?? 0, hit: (dayCount.get(d) ?? 0) >= mission }; });

  // ── 오늘 연락할 회원 (7일 안에 같은 종류로 연락한 회원은 뺌) ──
  const last = new Map((cs?.last ?? []).map((l) => [l.pid, l]));
  const fresh = (pid: number, kind: string) => { const l = last.get(pid); return !(l && l.kind === kind && now - Date.parse(l.at) < 7 * DAY); };
  const sub = (u: PfUser) => [typeLabel(u.accountType), u.school].filter(Boolean).join(" · ");
  const dd = (iso: string | null) => { if (!iso) return ""; const n = Math.ceil((Date.parse(iso) - now) / DAY); return n <= 0 ? "오늘" : `D-${n}`; };
  const acts: Act[] = [];
  const away = (u: PfUser) => !u.lastLoginAt || now - Date.parse(u.lastLoginAt) > 30 * DAY;
  // 만료 임박: 한 달째 안 들어온 회원을 먼저(연장보다 이탈이 먼저 온다)
  for (const q of passes.filter((q) => q.s === "soon").sort((a, b) => Number(away(byId.get(b.p.userId)!)) - Number(away(byId.get(a.p.userId)!)))) {
    const u = byId.get(q.p.userId)!, idle = away(u);
    if (fresh(u.id, "expiring")) acts.push({ pid: u.id, kind: "expiring", name: pfLabel(u), sub: sub(u), email: maskEmail(u.email), due: `만료 ${dd(q.p.expiresAt)}${idle ? " · 30일+ 미접속" : ""}`, idle, last: last.get(u.id) });
  }
  // 예산 시즌(11~1월) — 3월 1일 전에 끝나는 이용권을 가진 교사 · 강사 · 기관 회원. 만료 임박(2주)은 위에서 먼저 잡는다.
  //   시즌 결과는 cs.budget(예산 연락만, 120일)으로 본다 — 다른 종류 연락이 마지막이어도 덮이지 않게
  const month = Number(today.slice(5, 7));
  if (month >= 11 || month === 1) {
    const y = Number(today.slice(0, 4)) + (month >= 11 ? 1 : 0);
    const cutoff = Date.parse(`${y}-03-01T00:00:00+09:00`), seasonStart = Date.parse(`${y - 1}-11-01T00:00:00+09:00`);
    // 결과별: 구매함 · 거절 · 연락함 = 이 철엔 끝 / 관심 있음 · 부재 = 7일 뒤 다시(견적 · 사용 요약 후속)
    const bLast = new Map((cs?.budget ?? []).map((b) => [b.pid, b]));
    const settled = (pid: number) => {
      const b = bLast.get(pid); if (!b || Date.parse(b.at) < seasonStart) return false;
      return b.result === "noanswer" || b.result === "interested" ? now - Date.parse(b.at) < 7 * DAY : true;
    };
    const near = new Map<number, number>();
    for (const q of passes) {
      if (q.s !== "live" || !q.p.expiresAt || Date.parse(q.p.expiresAt) >= cutoff) continue;
      const u = byId.get(q.p.userId)!;
      // 학교 예산과 이어지는 계정만(교사 · 강사 · 기관) — 개인 · 학부모 · 학생은 뺀다.
      // 유료이거나, 3일 체험권이 아닌 이용권으로 최근 30일에 수업한 회원
      if (!SCHOOL_TYPES.has(u.accountType)) continue;
      if (!(isPaid(q.p) || (u.s30 > 0 && (q.p.durationDays ?? 0) > 3))) continue;
      const at = Date.parse(q.p.expiresAt);
      if (!near.has(u.id) || at < near.get(u.id)!) near.set(u.id, at);
    }
    for (const [pid, at] of Array.from(near).sort((a, b) => a[1] - b[1])) {
      if (settled(pid) || acts.some((a) => a.pid === pid)) continue;
      const u = byId.get(pid)!;
      acts.push({ pid, kind: "budget", name: pfLabel(u), sub: sub(u), email: maskEmail(u.email), due: `만료 ${seoulDate(at).slice(5).replace("-", ".")}${u.s30 ? ` · 30일 수업 ${u.s30}` : ""}`, last: last.get(pid) });
    }
  }
  // 유료 전환 후보: 무료권으로 수업을 1회 이상 열었고 이용 중인 유료권이 없는 회원 (현황 「유료 전환 후보」와 같은 기준)
  const paidLive = new Set(passes.filter((q) => passLive(q.s) && isPaid(q.p)).map((q) => q.p.userId));
  const freeLive = new Set(passes.filter((q) => passLive(q.s) && !isPaid(q.p)).map((q) => q.p.userId));
  for (const u of people.filter((u) => freeLive.has(u.id) && !paidLive.has(u.id) && u.sAll > 0).sort((a, b) => b.sAll - a.sAll))
    if (fresh(u.id, "convert") && !acts.some((a) => a.pid === u.id)) acts.push({ pid: u.id, kind: "convert", name: pfLabel(u), sub: sub(u), email: maskEmail(u.email), due: `수업 ${u.sAll}회`, last: last.get(u.id) });
  for (const q of passes.filter((q) => q.s === "before" && q.p.activateBy && Date.parse(q.p.activateBy) - now <= 7 * DAY)) { const u = byId.get(q.p.userId)!; if (fresh(u.id, "unstarted") && !acts.some((a) => a.pid === u.id)) acts.push({ pid: u.id, kind: "unstarted", name: pfLabel(u), sub: sub(u), email: maskEmail(u.email), due: `시작 기한 ${dd(q.p.activateBy)}`, last: last.get(u.id) }); }
  for (const u of people.filter((u) => paidLive.has(u.id) && away(u))) if (fresh(u.id, "idle_paid") && !acts.some((a) => a.pid === u.id)) acts.push({ pid: u.id, kind: "idle_paid", name: pfLabel(u), sub: sub(u), email: maskEmail(u.email), due: "30일+ 미접속", last: last.get(u.id) });
  for (const u of people.filter((u) => now - Date.parse(u.createdAt) <= 3 * DAY)) if (fresh(u.id, "new") && !acts.some((a) => a.pid === u.id)) acts.push({ pid: u.id, kind: "new", name: pfLabel(u), sub: sub(u), email: maskEmail(u.email), due: "가입 " + seoulDate(u.createdAt).slice(5).replace("-", "."), last: last.get(u.id) });

  // 같은 회원이 같은 이유로 두 번 나오지 않게(만료 임박 이용권이 둘인 경우 등)
  const seenAct = new Set<string>();
  for (let i = acts.length - 1; i >= 0; i--) { const k = `${acts[i].kind}${acts[i].pid}`; if (seenAct.has(k)) acts.splice(i, 1); else seenAct.add(k); }

  // ── 결론 3줄 (쉬운 말) ──
  const lines: { tone: "good" | "mid" | "bad"; text: string }[] = [];
  const signups7 = people.filter((u) => inLast7(u.createdAt, now)).length;
  lines.push({ tone: signups7 >= 5 ? "good" : "mid", text: `최근 7일 새 가입 ${signups7}명, 7일 안에 들어온 회원 ${C.active7}명 (전체 ${C.people}명의 ${Math.round((C.active7 / Math.max(1, C.people)) * 100)}%)` });
  const profit = C.revenue.r30 - C.cost.month;
  lines.push({ tone: profit >= 0 ? "good" : "bad", text: C.revenue.r30 > 0
    ? `최근 30일 매출 ${won(C.revenue.r30)} · 한 달 비용 ${won(C.cost.month)} → ${profit >= 0 ? `${won(profit)} 남음` : `${won(-profit)} 모자람`}`
    : `한 달 운영비 ${won(C.cost.month)}을 쓰는데 최근 30일 확인된 판매가 없어요, 유료 전환이 가장 급해요` });
  const top = acts.length ? Object.entries(acts.reduce<Record<string, number>>((m, a) => ({ ...m, [a.kind]: (m[a.kind] ?? 0) + 1 }), {})).sort((a, b) => b[1] - a[1])[0] : null;
  lines.push({ tone: acts.length ? "mid" : "good", text: acts.length
    ? `오늘 연락할 회원 ${acts.length}명, 가장 많은 건 「${ACT_LABEL[top![0] as ActKind].title}」 ${top![1]}명`
    : "오늘 따로 연락할 회원은 없어요" });

  // ── 배지 (자동, 저장 없음) ──
  const anySale = x.passes.some((p) => ids.has(p.userId) && p.source === "purchase");
  const badges = [
    { key: "first", icon: "🎯", label: "첫 판매", got: anySale, hint: "구매로 이용권이 생기면" },
    { key: "m100", icon: "👥", label: "회원 100명", got: C.people >= 100, hint: `지금 ${C.people}명` },
    { key: "half", icon: "🏃", label: "월 목표 절반", got: goals.some((g) => g.done >= g.goal / 2), hint: goals.length ? "목표 하나라도 50%" : "월 목표를 정하면" },
    { key: "full", icon: "🏆", label: "월 목표 달성", got: goals.some((g) => g.done >= g.goal), hint: goals.length ? "목표 하나라도 100%" : "월 목표를 정하면" },
    { key: "s5", icon: "🔥", label: "연락 5일 연속", got: best >= 5, hint: `최고 ${best}일` },
    { key: "s20", icon: "💎", label: "연락 20일 연속", got: best >= 20, hint: `최고 ${best}일` },
  ];
  return { goals, mission, todayContacts, streak, best, week, acts, lines, badges, day, dim, left, weekBoard: cs?.week ?? [] };
}

