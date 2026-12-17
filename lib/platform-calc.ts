// 운영 분석 계산 — 한 곳. 화면이 이걸 불러 그린다(설정을 바꾸면 바로 다시 계산).
//   모든 숫자는 「무엇으로 셌는가」를 how 에 같이 담는다 — 화면에서 마우스를 올리면 보인다.
//   돈은 원(KRW). Vercel 은 USD → 설정 환율로 바꾼다.
import {
  isInternal, isPaid, passLive, passState, seoulDate, userScore,
  type PfClass, type PfDay, type PfInternal, type PfKit, type PfPass, type PfUser,
} from "./platform-words";

const DAY = 86_400_000;

export interface CostPart { usd: number; byService: Record<string, number>; byProject: Record<string, number>; byDay: Record<string, number> }
export interface CostData { month?: string; mtd?: CostPart; daysInMonth?: number; dayOfMonth?: number; prevMonth?: string; prev?: CostPart; fetchedAt?: string }
export interface FixedCost { name: string; amount: number; currency: "KRW" | "USD"; group: "aws" | "other" }
export interface PriceRow { group: string; name: string; months: number; capacity: number; price: number; ratio: number; free: boolean }
export interface Targets {
  costRatio: [number, number]; activeRate: [number, number]; paidRate: [number, number]; avgScore: [number, number]; revenueMonthly: number | null;
  /** 팀 월 목표 — 새 가입 · 무료권 시작 · 새 유료 이용권, 하루 연락 미션(건) */
  signupsMonthly?: number | null; activationsMonthly?: number | null; paidMonthly?: number | null; missionDaily?: number;
}
export interface Settings {
  fx: number; fixed: FixedCost[]; prices: Record<string, number>; adminGrantIsSale: boolean; renewPct: number; contentMap: Record<string, number[]>;
  priceRows?: PriceRow[]; fees?: { cafe24: number | null; pg: number | null }; targets?: Targets;
  awsHistory?: Record<string, Record<string, { amount: number; currency: string }>>;
  /** 서버 증설 기준 — 활성 회원이 이 수를 넘을 때마다 월 stepUSD 가 더 든다(가정) */
  capacity?: { activeLimit: number; stepUSD: number };
  /** 키트 1개 원가(원) — 모르면 null */
  kitCost?: number | null;
}
export const DEFAULT_TARGETS: Targets = { costRatio: [0.5, 1], activeRate: [0.4, 0.2], paidRate: [0.15, 0.05], avgScore: [60, 25], revenueMonthly: null,
  signupsMonthly: null, activationsMonthly: null, paidMonthly: null, missionDaily: 5 };
export interface WebProj { name: string; enabled: boolean; v30?: { visitors: number; pageviews: number } }
export interface CalcInput {
  now: number; users: PfUser[]; passes: PfPass[]; classes: PfClass[]; kits: PfKit[]; daily: PfDay[];
  internal: PfInternal; prevUserScore: Record<number, number>;
  quality?: { openSessions: number; longSessions: number; medianMinutes: number | null };
  cost: CostData | null; web: WebProj[]; settings: Settings;
}

export interface Anomaly { level: "high" | "mid" | "info"; title: string; detail: string; kind: "usage" | "cost" | "account" | "data" }

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

/**
 * 고정비 / 변동비 — 회원 · 사용량이 늘어도 그대로인 돈인가.
 *   고정: Vercel 요금제 · 팀 좌석, AWS RDS · EC2 기본 · 세금 · VPC 등(서버를 켜 둔 값)
 *   변동: 함수 실행 · 전송량 · 빌드 · 분석 이벤트 · 저장 공간 · 데이터 전송 · S3
 */
export function costKind(label: string): "fixed" | "variable" {
  const l = label.toLowerCase();
  if (/\bpro\b|team seats|좌석|rds|ec2|세금|부가세|기타 aws|lightsail|vpc/.test(l)) return "fixed";
  return "variable";
}
const mean = (xs: number[]) => (xs.length ? sum(xs) / xs.length : 0);
const sd = (xs: number[]) => { const m = mean(xs); return Math.sqrt(mean(xs.map((x) => (x - m) ** 2))); };
const md = (d: string) => `${d.slice(5, 7)}.${d.slice(8, 10)}`;

/** 판매로 세는 이용권인가 — 구매(+설정에 따라 관리자 지급 유료권) */
export function isSale(p: PfPass, s: Settings): boolean {
  if (p.source === "purchase") return true;
  return s.adminGrantIsSale && p.source === "admin_grant" && p.kind === "paid";
}
/** 이용권 기간(개월) — 플랜 이름(「12개월권」)이 먼저, 없으면 기간(일) */
export function monthsOf(p: PfPass): number | null {
  const m = p.plan.match(/(\d+)\s*개월/);
  if (m) return Number(m[1]);
  if (p.durationDays) return Math.max(1, Math.round(p.durationDays / 30));
  return null;
}
/**
 * 판매가(원, 매출로 볼 몫까지 곱한 값). 가격표(기간 × 학생 수)에서 찾는다:
 *   같은 기간 줄 중 학생 수가 같거나 바로 위인 줄 — 없으면 가장 큰 줄. 정확히 안 맞으면 est(추정).
 *   가격표에 없으면 플랜 이름 가격(prices), 그래도 없으면 null(가격 미정).
 */
export function priceInfo(p: PfPass, s: Settings): { price: number; est: boolean } | null {
  const rows = s.priceRows ?? [];
  if (!p.plan && p.source === "purchase") {
    const kit = rows.find((r) => r.group === "키트 구매");
    if (kit) return { price: kit.price * kit.ratio, est: false };
  }
  const mo = monthsOf(p);
  if (mo && rows.length) {
    const same = rows.filter((r) => r.months === mo && !r.free).sort((a, b) => a.capacity - b.capacity);
    if (same.length) {
      const cap = p.capacity ?? 1;
      const hit = same.find((r) => r.capacity >= cap) ?? same[same.length - 1];
      return { price: hit.price * hit.ratio, est: hit.capacity !== cap };
    }
  }
  if (p.plan in s.prices) return { price: s.prices[p.plan], est: false };
  return null;
}
export const priceOf = (p: PfPass, s: Settings) => priceInfo(p, s)?.price ?? 0;

export function compute(x: CalcInput) {
  const { now, settings: S } = x;
  const fx = S.fx || 1400;
  const people = x.users.filter((u) => !u.deletedAt && !isInternal(u, x.internal));
  const ids = new Set(people.map((u) => u.id));
  const passes = x.passes.filter((p) => ids.has(p.userId)).map((p) => ({ p, s: passState(p, now) }));
  const seen = (u: PfUser, d: number) => !!u.lastLoginAt && now - Date.parse(u.lastLoginAt) <= d * DAY;
  const active7 = people.filter((u) => seen(u, 7)).length;
  const active30 = people.filter((u) => seen(u, 30)).length;
  const paidUsers = new Set(passes.filter((q) => passLive(q.s) && isPaid(q.p)).map((q) => q.p.userId));
  const last30 = x.daily.slice(-30);
  const sessions30 = sum(last30.map((d) => d.sessions));
  const minutes30 = sum(last30.map((d) => d.minutes));
  const scores = people.map((u) => userScore(u, now));
  const avgScore = Math.round(mean(scores.filter((_, i) => seen(people[i], 30))));

  // ── 비용 (한 달) ──
  const fixedKRW = sum(S.fixed.map((f) => (f.currency === "USD" ? f.amount * fx : f.amount)));
  const awsKRW = sum(S.fixed.filter((f) => f.group === "aws").map((f) => (f.currency === "USD" ? f.amount * fx : f.amount)));
  const c = x.cost;
  const vercelPrevUSD = c?.prev?.usd ?? 0;
  const vercelProjUSD = c?.mtd && c.dayOfMonth ? (c.mtd.usd / c.dayOfMonth) * (c.daysInMonth ?? 30) : 0;
  // 한 달 기준: 지난달이 있으면 지난달, 없으면 이번 달 추정
  const vercelMonthUSD = vercelPrevUSD || vercelProjUSD;
  const vercelKRW = vercelMonthUSD * fx;
  const monthCost = vercelKRW + fixedKRW;
  const costBasis = vercelPrevUSD ? `Vercel ${c?.prevMonth} 실제 $${vercelPrevUSD.toFixed(2)}` : vercelProjUSD ? `Vercel 이번 달 추정 $${vercelProjUSD.toFixed(2)}` : "Vercel 비용 없음";
  const projSource = (vercelPrevUSD ? c?.prev : c?.mtd)?.byProject ?? {};
  const projScale = vercelPrevUSD ? 1 : (c?.dayOfMonth ? (c.daysInMonth ?? 30) / c.dayOfMonth : 1);
  const svcSource = (vercelPrevUSD ? c?.prev : c?.mtd)?.byService ?? {};
  const costParts = [
    ...Object.entries(svcSource).map(([k, v]) => ({ label: `Vercel · ${k}`, krw: v * projScale * fx, group: "vercel" as const })),
    ...S.fixed.map((f) => ({ label: f.name, krw: f.currency === "USD" ? f.amount * fx : f.amount, group: f.group })),
  ].filter((r) => r.krw >= 1).sort((a, b) => b.krw - a.krw).map((r) => ({ ...r, kind: costKind(r.label) }));
  const fixedAll = sum(costParts.filter((r) => r.kind === "fixed").map((r) => r.krw));
  const variableAll = sum(costParts.filter((r) => r.kind === "variable").map((r) => r.krw));
  // 월별 비용 흐름 — AWS(요청서 · 월별 청구) + Vercel(지난달 · 이번 달 추정)
  const awsHist = (S as Settings & { awsHistory?: Record<string, Record<string, { amount: number; currency: string }>> }).awsHistory ?? {};
  const monthsCost = Array.from(new Set([...Object.keys(awsHist), c?.prevMonth, c?.month].filter(Boolean) as string[])).sort().slice(-6).map((m) => {
    const aws = sum(Object.values(awsHist[m] ?? {}).map((v) => (v.currency === "USD" ? v.amount * fx : v.amount)));
    const vUSD = m === c?.prevMonth ? vercelPrevUSD : m === c?.month ? vercelProjUSD : 0;
    const partial = m === c?.month;
    // 이번 달 AWS 는 지금까지 금액 → 월말 추정
    const awsAdj = partial && c?.dayOfMonth ? (aws / c.dayOfMonth) * (c.daysInMonth ?? 30) : aws;
    return { m, aws: awsAdj, vercel: vUSD * fx, partial };
  });

  const perActive = active30 ? monthCost / active30 : 0;
  const perPaid = paidUsers.size ? monthCost / paidUsers.size : 0;
  const perSession = sessions30 ? monthCost / sessions30 : 0;
  const perUser = people.length ? monthCost / people.length : 0;

  // ── 매출 ──
  const sales = passes.filter((q) => isSale(q.p, S));
  const in30 = (iso: string | null) => !!iso && now - Date.parse(iso) <= 30 * DAY;
  const sales30 = sales.filter((q) => in30(q.p.grantedAt));
  const feeRate = ((S.fees?.cafe24 ?? 0) + (S.fees?.pg ?? 0)) / 100;
  const revenue30Gross = sum(sales30.map((q) => priceOf(q.p, S)));
  const revenue30 = revenue30Gross * (1 - feeRate);
  const estimated = sales30.filter((q) => priceInfo(q.p, S)?.est).length;
  const unpriced = Array.from(new Set(sales.filter((q) => !priceInfo(q.p, S)).map((q) => q.p.plan)));
  const adminPaid = passes.filter((q) => q.p.source === "admin_grant" && q.p.kind === "paid").length;
  // 이번 달(서울) 매출 · 목표
  const monthStart = `${seoulDate(now).slice(0, 7)}-01`;
  const salesMonth = sales.filter((q) => q.p.grantedAt && seoulDate(q.p.grantedAt) >= monthStart);
  const revenueMonth = sum(salesMonth.map((q) => priceOf(q.p, S))) * (1 - feeRate);
  const day = Number(seoulDate(now).slice(8, 10));
  const dim = new Date(Date.UTC(Number(monthStart.slice(0, 4)), Number(monthStart.slice(5, 7)), 0)).getUTCDate();
  const T = { ...DEFAULT_TARGETS, ...(S.targets ?? {}) };
  const target = T.revenueMonthly;
  const pace = day ? (revenueMonth / day) * dim : 0;
  // 이번 달 하루씩 쌓이는 매출(목표 그래프)
  const cumulative: number[] = [];
  for (let d = 1, acc = 0; d <= dim; d++) {
    if (d <= day) {
      const key = `${monthStart.slice(0, 8)}${String(d).padStart(2, "0")}`;
      acc += sum(salesMonth.filter((q) => seoulDate(q.p.grantedAt!) === key).map((q) => priceOf(q.p, S))) * (1 - feeRate);
      cumulative.push(acc);
    }
  }
  // 월 반복 매출 환산: 기간이 있는 이용 중 판매권은 가격 × 30 / 기간
  const mrr = sum(sales.filter((q) => passLive(q.s) && (q.p.durationDays ?? 0) > 0).map((q) => priceOf(q.p, S) * 30 / (q.p.durationDays as number)));
  // 다음 30일 예상: ① 신규 = 최근 4주 하루 평균 가입 × 30 × 가입→구매 비율 × 평균 판매가
  const joined90 = people.filter((u) => now - Date.parse(u.createdAt) <= 90 * DAY);
  const buyers90 = new Set(sales.filter((q) => q.p.grantedAt && now - Date.parse(q.p.grantedAt) <= 90 * DAY).map((q) => q.p.userId));
  const conv = joined90.length ? joined90.filter((u) => buyers90.has(u.id)).length / joined90.length : 0;
  const prices90 = sales.filter((q) => q.p.grantedAt && now - Date.parse(q.p.grantedAt) <= 90 * DAY).map((q) => priceOf(q.p, S)).filter((v) => v > 0);
  const avgPrice = mean(prices90);
  const signupsPerDay = mean(x.daily.slice(-28).map((d) => d.signups));
  const fNew = signupsPerDay * 30 * conv * avgPrice * (1 - feeRate);
  // ② 갱신 = 30일 안에 끝나는 판매권 × 갱신 비율 × 가격
  const ending = sales.filter((q) => passLive(q.s) && q.p.expiresAt && Date.parse(q.p.expiresAt) - now <= 30 * DAY);
  const fRenew = sum(ending.map((q) => priceOf(q.p, S))) * (S.renewPct / 100) * (1 - feeRate);
  const forecast = fNew + fRenew;
  // 범위: 최근 4주 주별 가입 흔들림만큼
  const weeks = [0, 1, 2, 3].map((w) => sum(x.daily.slice(-(w + 1) * 7, w ? -w * 7 : undefined).map((d) => d.signups)));
  const cv = mean(weeks) ? sd(weeks) / mean(weeks) : 0.3;
  const forecastLow = Math.max(0, fNew * (1 - cv)) + fRenew;
  const forecastHigh = fNew * (1 + cv) + fRenew;

  // ── 매출 구성 · 마진 기준선 (최근 1년 — 판매가 적어 짧게 자르면 비어 보인다) — 판매를 키트 · 기관 계정 · 교사/개인 계정으로 나눈다 ──
  //   결제한 쪽(학교 예산인지 개인 카드인지)은 플랫폼 기록에 없다 → 계정 종류로 나눈 근사치다.
  //   마진 = 수수료 뺀 매출 − 키트 원가(설정에 있을 때만). 운영비는 3달치를 따로 견준다.
  const MIX_DAYS = 365;
  const inMix = (iso: string | null) => !!iso && now - Date.parse(iso) <= MIX_DAYS * DAY;
  // 나중에 탈퇴한 고객의 지난 구매도 매출이다 — 내부 계정만 빼고 탈퇴 회원은 넣는다
  const userById = new Map(x.users.map((u) => [u.id, u]));
  const buyerOk = new Set(x.users.filter((u) => !isInternal(u, x.internal)).map((u) => u.id));
  type MixKey = "kit" | "org" | "teacher";
  const mixOf = (q: { p: PfPass }): MixKey => (!q.p.plan && q.p.source === "purchase") ? "kit"
    : userById.get(q.p.userId)?.accountType === "public_org" ? "org" : "teacher";
  const mixSales = x.passes.filter((p) => buyerOk.has(p.userId) && isSale(p, S) && inMix(p.grantedAt)).map((p) => ({ p }));
  const mixRows = (["teacher", "org", "kit"] as MixKey[]).map((k) => {
    const xs = mixSales.filter((q) => mixOf(q) === k);
    const gross = sum(xs.map((q) => priceOf(q.p, S)));
    const fee = gross * feeRate;
    const cogs = k === "kit" && S.kitCost != null ? xs.length * S.kitCost : null;
    return { key: k, n: xs.length, buyers: new Set(xs.map((q) => q.p.userId)).size, gross, fee, net: gross - fee, cogs, margin: cogs === null ? null : gross - fee - cogs };
  });
  const mixGross = sum(mixRows.map((r) => r.gross));
  const mixNet = sum(mixRows.map((r) => r.net));
  const mix = { days: MIX_DAYS, rows: mixRows, gross: mixGross, net: mixNet, cost12: monthCost * 12, kitCostSet: S.kitCost != null,
    unpricedN: mixSales.filter((q) => !priceInfo(q.p, S)).length,
    adminPaidOut: S.adminGrantIsSale ? 0 : x.passes.filter((p) => buyerOk.has(p.userId) && p.source === "admin_grant" && p.kind === "paid" && inMix(p.grantedAt)).length };

  // ── 콘텐츠 원가: 연결된 Vercel 프로젝트 비용은 그 키트에 바로, 나머지 공통비는 30일 수업 수 비율로 ──
  const kitById = new Map(x.kits.map((k) => [k.id, k]));
  const liveHolders = new Map<number, Set<number>>();
  for (const q of passes) if (passLive(q.s) && q.p.kitId) liveHolders.set(q.p.kitId, (liveHolders.get(q.p.kitId) ?? new Set()).add(q.p.userId));
  const direct = new Map<number, number>();
  let directTotal = 0;
  const unmappedProjects: { name: string; krw: number; pageviews: number }[] = [];
  const webByName = new Map(x.web.map((w) => [w.name, w]));
  for (const [proj, usd] of Object.entries(projSource)) {
    const krw = usd * projScale * fx;
    const map = S.contentMap[proj] ?? [];
    if (map.includes(0)) continue; // 「공통」 — 공통비로 나눈다
    const kitsFor = map.filter((id) => kitById.has(id));
    if (kitsFor.length) {
      directTotal += krw;
      for (const id of kitsFor) direct.set(id, (direct.get(id) ?? 0) + krw / kitsFor.length);
    } else if (proj !== "팀 공통" && proj !== "teamboard-aiot") {
      unmappedProjects.push({ name: proj, krw, pageviews: webByName.get(proj)?.v30?.pageviews ?? 0 });
    }
  }
  // 업무관리(teamboard-aiot) 비용은 플랫폼 콘텐츠 원가에서 뺀다
  const ownKRW = (projSource["teamboard-aiot"] ?? 0) * projScale * fx;
  const unmappedKRW = sum(unmappedProjects.map((p) => p.krw));
  const shared = Math.max(0, monthCost - directTotal - ownKRW - unmappedKRW);
  const kitSessions = sum(x.kits.map((k) => k.s30));
  const contents = x.kits.filter((k) => k.s30 > 0 || direct.has(k.id) || liveHolders.has(k.id)).map((k) => {
    const share = kitSessions ? (k.s30 / kitSessions) * shared : 0;
    const d = direct.get(k.id) ?? 0;
    const total = d + share;
    const users = liveHolders.get(k.id)?.size ?? 0;
    return {
      id: k.id, name: k.name, sessions30: k.s30, teachers30: k.teachers30, users, direct: d, shared: share, total,
      perSession: k.s30 ? total / k.s30 : null, perUser: users ? total / users : null,
    };
  }).sort((a, b) => b.total - a.total);

  // ── 특이사항 ──
  const anomalies: Anomaly[] = [];
  const base = x.daily.slice(-35, -7), recent = x.daily.slice(-7);
  const metric = (key: "active" | "sessions" | "signups", label: string, unit: string) => {
    const vals = base.map((d) => d[key]); const m = mean(vals), s = sd(vals);
    for (const d of recent) {
      const v = d[key];
      if (m >= 1 && v >= m + 2 * Math.max(s, 1) && v >= 3) anomalies.push({ level: v >= m * 3 ? "high" : "mid", kind: "usage", title: `${md(d.d)} ${label} ${v}${unit}`, detail: `평소(4주 평균 ${m.toFixed(1)}${unit})의 ${(v / m).toFixed(1)}배` });
    }
    const r = mean(recent.map((d) => d[key]));
    if (m >= 3 && r <= m * 0.5) anomalies.push({ level: "mid", kind: "usage", title: `최근 7일 ${label}가 줄었습니다`, detail: `하루 평균 ${r.toFixed(1)}${unit} — 4주 평균 ${m.toFixed(1)}${unit}의 ${Math.round((r / m) * 100)}%` });
  };
  metric("active", "접속자", "명"); metric("sessions", "수업", "회"); metric("signups", "가입", "명");
  if (c?.mtd?.byDay) {
    const days = Object.entries(c.mtd.byDay).sort(([a], [b]) => a.localeCompare(b));
    const vals = days.map(([, v]) => v); const m = mean(vals.slice(0, -1));
    for (const [d, v] of days.slice(-5)) if (m > 0.05 && v >= m * 3) anomalies.push({ level: "mid", kind: "cost", title: `${md(d)} Vercel 비용 $${v.toFixed(2)}`, detail: `이번 달 하루 평균 $${m.toFixed(2)}의 ${(v / m).toFixed(1)}배` });
  }
  if (vercelProjUSD && vercelPrevUSD && vercelProjUSD >= vercelPrevUSD * 1.3)
    anomalies.push({ level: "mid", kind: "cost", title: "이번 달 Vercel 비용이 지난달보다 많을 것 같습니다", detail: `추정 $${vercelProjUSD.toFixed(2)} · 지난달 $${vercelPrevUSD.toFixed(2)}` });
  const s7s = people.map((u) => u.s7).filter((v) => v > 0).sort((a, b) => a - b);
  const p95 = s7s.length ? s7s[Math.floor(s7s.length * 0.95)] : 0;
  for (const u of people) {
    if (u.s7 >= Math.max(10, p95) && u.s7 > 0) anomalies.push({ level: "info", kind: "account", title: `${u.name || "이름 없음"} — 7일 수업 ${u.s7}회`, detail: "수업이 몰린 계정 (단체 수업 · 테스트 여부 확인)" });
  }
  const paidIdle = people.filter((u) => paidUsers.has(u.id) && !seen(u, 30));
  if (paidIdle.length) anomalies.push({ level: "mid", kind: "account", title: `유료인데 30일 넘게 안 들어온 회원 ${paidIdle.length}명`, detail: paidIdle.slice(0, 5).map((u) => u.name || "이름 없음").join(" · ") + (paidIdle.length > 5 ? " …" : "") + " — 이탈 위험" });
  const dropped = people.filter((u) => x.prevUserScore[u.id] !== undefined && x.prevUserScore[u.id] - userScore(u, now) >= 20);
  if (dropped.length) anomalies.push({ level: "mid", kind: "account", title: `활성지수가 지난주보다 20점 넘게 떨어진 회원 ${dropped.length}명`, detail: dropped.slice(0, 5).map((u) => u.name || "이름 없음").join(" · ") });
  const soonStart = passes.filter((q) => q.s === "before" && q.p.activateBy && Date.parse(q.p.activateBy) - now <= 3 * DAY);
  if (soonStart.length) anomalies.push({ level: "info", kind: "account", title: `3일 안에 시작 기한이 끝나는 무료권 ${soonStart.length}개`, detail: "시작 안내 연락 대상" });
  if (x.quality && x.quality.longSessions > 0) anomalies.push({ level: "info", kind: "data", title: `종료를 안 누른 수업 ${x.quality.longSessions}회`, detail: `수업 시간 계산은 3시간까지만 셉니다 (중간값 ${x.quality.medianMinutes ?? "—"}분)` });
  if (unpriced.length) anomalies.push({ level: "info", kind: "data", title: "가격이 안 정해진 판매 플랜이 있습니다", detail: `${unpriced.map((p) => p || "키트 구매(플랜 없음)").join(" · ")} — 설정에서 가격을 넣어야 매출이 계산됩니다` });
  if (!S.adminGrantIsSale && adminPaid) anomalies.push({ level: "info", kind: "data", title: `관리자가 지급한 유료 이용권 ${adminPaid}개는 매출에 안 들어갑니다`, detail: "실제 판매를 관리자가 넣어 준 것이면 설정에서 「관리자 지급도 매출로 셈」을 켜세요 (주문 현황과 맞춰 보기)" });
  const order = { high: 0, mid: 1, info: 2 };
  anomalies.sort((a, b) => order[a.level] - order[b.level]);

  return {
    people: people.length, active7, active30, paidUsers: paidUsers.size, sessions30, minutes30, avgScore,
    targets: T,
    gauges: {
      costRatio: revenue30 > 0 ? monthCost / revenue30 : null,
      revenueTarget: target ? revenueMonth / target : null,
      activeRate: people.length ? active7 / people.length : 0,
      paidRate: people.length ? paidUsers.size / people.length : 0,
      avgScore: avgScore / 100,
    },
    cost: { month: monthCost, vercelKRW, fixedKRW, awsKRW, basis: costBasis, parts: costParts, fixedAll, variableAll, monthsCost, perActive, perPaid, perSession, perUser, mtdUSD: c?.mtd?.usd ?? 0, projUSD: vercelProjUSD, prevUSD: vercelPrevUSD, byDay: c?.mtd?.byDay ?? {} },
    revenue: { r30: revenue30, r30Gross: revenue30Gross, feeRate, estimated, adminPaid, month: revenueMonth, target, pace, day, dim, cumulative, mrr, forecast, forecastLow, forecastHigh, fNew, fRenew, conv, avgPrice, signupsPerDay, ending: ending.length, unpriced, profit: forecast - monthCost, sales30: sales30.length },
    contents, unmappedProjects, sharedKRW: shared, ownKRW, mix,
    anomalies,
    seoulToday: seoulDate(now),
  };
}
export type Calc = ReturnType<typeof compute>;
