// 운영 분석 (2026-12-15) — 서버 쪽: Vercel 비용 가져오기 · 관리자 설정(환율 · 고정비 · 플랜 가격 · 콘텐츠 연결).
//   계산은 화면(lib/platform-calc.ts)이 한다 — 설정을 바꾸면 바로 다시 그려지게.
//   Vercel 비용: GET /v1/billing/charges (FOCUS 형식, 한 줄에 JSON 하나). EffectiveCost(USD) 를 쓴다
//   매일 새벽 4시(한국) 기준으로 하루 한 번 가져온다(관리자 「새로 가져오기」로 바로 갱신)
import { query, queryOne } from "@/lib/db";
import { viaClaude } from "@/lib/claude-guard";
import { isAdmin, type SessionUser } from "@/lib/types";
import { PfError } from "@/lib/platform";
import { lastCycle } from "@/lib/vercel-web";

const SETTINGS_KEY = "platform_insight_settings";
const COST_KEY = "platform_cost_cache";

export interface FixedCost { name: string; amount: number; currency: "KRW" | "USD"; group: "aws" | "other" }
export interface InsightSettings {
  /** 1 USD = ? 원 */
  fx: number;
  /** 매달 나가는 비용(AWS · 도메인 등) — Vercel 은 자동이라 넣지 않는다 */
  fixed: FixedCost[];
  /** 플랜 이름 → 판매가(원). 이름 없는 구매(키트 구매)는 "" */
  prices: Record<string, number>;
  /** 관리자 지급 이용권도 매출로 셀까 (기관 계약을 관리자가 넣어 주는 경우) */
  adminGrantIsSale: boolean;
  /** 만료되는 유료 이용권 중 다시 사는 비율(%) — 예상 매출용 */
  renewPct: number;
  /** Vercel 프로젝트 이름 → 플랫폼 키트 번호들 (콘텐츠 원가 배분). [0] 은 「공통」(공통비로 나눔) */
  contentMap: Record<string, number[]>;
  /** 가격표 — 기간(개월) × 학생 수. 요청서 「A 가격」에서 온다 */
  priceRows: PriceRow[];
  /** 판매 수수료(%) — 모르면 null */
  fees: { cafe24: number | null; pg: number | null };
  /** 게이지 기준 [좋음, 나쁨] + 월 매출 목표(원) */
  targets: { costRatio: [number, number]; activeRate: [number, number]; paidRate: [number, number]; avgScore: [number, number]; revenueMonthly: number | null;
    signupsMonthly?: number | null; activationsMonthly?: number | null; paidMonthly?: number | null; missionDaily?: number };
  /** AWS 월별 청구(요청서 「B 비용」) — 월 → 항목 → 금액 */
  awsHistory: Record<string, Record<string, { amount: number; currency: "KRW" | "USD" }>>;
  /** 알림 · 내려받기 바람 (다음 단계에서 쓴다) */
  alerts: { situation: string; on: boolean; who: string; how: string }[];
  downloads: { file: string; on: boolean; columns: string; format: string; fullEmail: boolean; cycle: string }[];
  /** 서버 증설 가정 — 활성 회원 activeLimit 명마다 월 stepUSD 더 */
  capacity: { activeLimit: number; stepUSD: number };
  /** 키트 1개 원가(원, 부품 · 조립 · 배송) — 모르면 null. 매출 구성의 키트 마진에 쓴다 */
  kitCost?: number | null;
}
export interface PriceRow { group: string; name: string; months: number; capacity: number; price: number; ratio: number; free: boolean }
export const DEFAULT_SETTINGS: InsightSettings = {
  fx: 1400, fixed: [], prices: {}, adminGrantIsSale: false, renewPct: 30, contentMap: {}, priceRows: [], fees: { cafe24: null, pg: null },
  targets: { costRatio: [0.5, 1], activeRate: [0.4, 0.2], paidRate: [0.15, 0.05], avgScore: [60, 25], revenueMonthly: null },
  awsHistory: {}, alerts: [], downloads: [], capacity: { activeLimit: 500, stepUSD: 30 },
};

export async function getSettings(): Promise<InsightSettings> {
  const r = await queryOne<{ value: Partial<InsightSettings> }>(`SELECT value FROM config WHERE key = $1`, [SETTINGS_KEY]);
  const v = r?.value ?? {};
  return { ...DEFAULT_SETTINGS, ...v, targets: { ...DEFAULT_SETTINGS.targets, ...(v.targets ?? {}) }, fees: { ...DEFAULT_SETTINGS.fees, ...(v.fees ?? {}) } };
}

const num = (v: unknown, min: number, max: number, dflt: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : dflt;
};
export async function setSettings(s: SessionUser, body: unknown): Promise<InsightSettings> {
  if (!isAdmin(s) || viaClaude(s)) throw new PfError("운영 분석 설정은 관리자가 화면에서 바꿉니다.", 403);
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const cur = await getSettings();
  const next: InsightSettings = { ...cur };
  if (b.fx !== undefined) next.fx = num(b.fx, 100, 10_000, cur.fx);
  if (b.renewPct !== undefined) next.renewPct = num(b.renewPct, 0, 100, cur.renewPct);
  if (b.adminGrantIsSale !== undefined) next.adminGrantIsSale = b.adminGrantIsSale === true;
  if (Array.isArray(b.fixed)) {
    next.fixed = b.fixed.slice(0, 30).flatMap((x) => {
      const f = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
      const name = String(f.name ?? "").trim().slice(0, 60);
      if (!name) return [];
      return [{ name, amount: num(f.amount, 0, 1e10, 0), currency: f.currency === "USD" ? "USD" : "KRW", group: f.group === "other" ? "other" : "aws" } as FixedCost];
    });
  }
  if (b.prices && typeof b.prices === "object") {
    next.prices = Object.fromEntries(Object.entries(b.prices as Record<string, unknown>).slice(0, 60)
      .map(([k, v]) => [k.slice(0, 80), num(v, 0, 1e9, 0)]));
  }
  if (b.contentMap && typeof b.contentMap === "object") {
    next.contentMap = Object.fromEntries(Object.entries(b.contentMap as Record<string, unknown>).slice(0, 60)
      .map(([k, v]) => [k.slice(0, 100), Array.isArray(v) ? v.map(Number).filter((x) => Number.isInteger(x) && x >= 0).slice(0, 20) : []]));
  }
  const o = (x: unknown) => (x && typeof x === "object" ? (x as Record<string, unknown>) : {});
  const txt = (x: unknown, n = 120) => String(x ?? "").trim().slice(0, n);
  const pct = (x: unknown) => (x === null || x === "" || x === undefined ? null : num(x, 0, 100, 0));
  if (Array.isArray(b.priceRows)) {
    next.priceRows = b.priceRows.slice(0, 80).flatMap((x) => {
      const r = o(x); const name = txt(r.name, 80);
      if (!name) return [];
      return [{ group: txt(r.group, 30), name, months: num(r.months, 0, 60, 0), capacity: num(r.capacity, 0, 10_000, 0),
        price: num(r.price, 0, 1e9, 0), ratio: num(r.ratio, 0, 1, 1), free: r.free === true }];
    });
  }
  if (b.capacity !== undefined) { const c = o(b.capacity); next.capacity = { activeLimit: num(c.activeLimit, 10, 1e6, 500), stepUSD: num(c.stepUSD, 0, 1e5, 30) }; }
  if (b.fees !== undefined) { const f = o(b.fees); next.fees = { cafe24: pct(f.cafe24), pg: pct(f.pg) }; }
  if (b.kitCost !== undefined) next.kitCost = b.kitCost === null || b.kitCost === "" ? null : num(b.kitCost, 0, 1e8, 0);
  if (b.targets !== undefined) {
    const t = o(b.targets), pair = (x: unknown, d: [number, number]): [number, number] =>
      Array.isArray(x) && x.length === 2 ? [num(x[0], 0, 1e4, d[0]), num(x[1], 0, 1e4, d[1])] : d;
    const c = cur.targets;
    next.targets = { costRatio: pair(t.costRatio, c.costRatio), activeRate: pair(t.activeRate, c.activeRate), paidRate: pair(t.paidRate, c.paidRate),
      avgScore: pair(t.avgScore, c.avgScore), revenueMonthly: t.revenueMonthly === null || t.revenueMonthly === "" ? null : (t.revenueMonthly === undefined ? c.revenueMonthly : num(t.revenueMonthly, 0, 1e11, 0)) };
    const goal = (k: "signupsMonthly" | "activationsMonthly" | "paidMonthly") =>
      t[k] === null || t[k] === "" ? null : t[k] === undefined ? (c[k] ?? null) : num(t[k], 0, 1e7, 0);
    next.targets.signupsMonthly = goal("signupsMonthly"); next.targets.activationsMonthly = goal("activationsMonthly"); next.targets.paidMonthly = goal("paidMonthly");
    next.targets.missionDaily = t.missionDaily === undefined ? (c.missionDaily ?? 5) : num(t.missionDaily, 0, 200, 5);
  }
  if (b.awsHistory !== undefined) {
    next.awsHistory = Object.fromEntries(Object.entries(o(b.awsHistory)).filter(([m]) => /^\d{4}-\d{2}$/.test(m)).slice(0, 36).map(([m, items]) => [m,
      Object.fromEntries(Object.entries(o(items)).slice(0, 30).map(([k, v]) => { const it = o(v); return [txt(k, 60), { amount: num(it.amount, 0, 1e10, 0), currency: it.currency === "KRW" ? "KRW" : "USD" }]; }))]));
  }
  if (Array.isArray(b.alerts)) next.alerts = b.alerts.slice(0, 20).map((x) => { const a = o(x); return { situation: txt(a.situation, 100), on: a.on === true, who: txt(a.who, 60), how: txt(a.how, 30) }; });
  if (Array.isArray(b.downloads)) next.downloads = b.downloads.slice(0, 20).map((x) => { const d = o(x); return { file: txt(d.file, 40), on: d.on === true, columns: txt(d.columns, 300), format: txt(d.format, 20), fullEmail: d.fullEmail === true, cycle: txt(d.cycle, 20) }; });
  await query(`INSERT INTO config (key, value) VALUES ($1, $2::jsonb) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
    [SETTINGS_KEY, JSON.stringify(next)]);
  return next;
}

// ── Vercel 비용 ───────────────────────────────────────────────────
export interface CostPart { usd: number; byService: Record<string, number>; byProject: Record<string, number>; byDay: Record<string, number> }
export interface VercelCost { fetchedAt: string; month: string; mtd: CostPart; daysInMonth: number; dayOfMonth: number; prevMonth: string; prev: CostPart }
export type CostView = { configured: false } | ({ configured: true; stale: boolean; error?: string } & Partial<VercelCost>);

const team = () => (process.env.VERCEL_TEAM_ID ? `teamId=${encodeURIComponent(process.env.VERCEL_TEAM_ID)}`
  : `slug=${encodeURIComponent(process.env.VERCEL_TEAM_SLUG || "eduino-labs-projects")}`);

async function charges(from: string, to: string): Promise<CostPart> {
  const r = await fetch(`https://api.vercel.com/v1/billing/charges?from=${from}&to=${to}&${team()}`, {
    headers: { Authorization: `Bearer ${process.env.VERCEL_ANALYTICS_TOKEN}` }, cache: "no-store", signal: AbortSignal.timeout(30_000),
  });
  const text = await r.text();
  if (!r.ok) {
    let msg = `Vercel 비용 ${r.status}`;
    try { msg = JSON.parse(text)?.error?.message ?? msg; } catch { /* 글자 그대로 */ }
    throw new Error(msg);
  }
  const part: CostPart = { usd: 0, byService: {}, byProject: {}, byDay: {} };
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    let row: Record<string, unknown>;
    try { row = JSON.parse(line); } catch { continue; }
    const c = Number(row.EffectiveCost) || 0;
    if (!c) continue;
    const svc = String(row.ServiceName ?? "기타");
    const tags = (row.Tags ?? {}) as Record<string, unknown>;
    const proj = String(tags.ProjectName ?? "") || "팀 공통";
    const day = String(row.ChargePeriodStart ?? "").slice(0, 10);
    part.usd += c;
    part.byService[svc] = (part.byService[svc] ?? 0) + c;
    part.byProject[proj] = (part.byProject[proj] ?? 0) + c;
    if (day) part.byDay[day] = (part.byDay[day] ?? 0) + c;
  }
  return part;
}

const ymd = (d: Date) => d.toISOString().slice(0, 10);
async function fetchCost(): Promise<VercelCost> {
  const now = new Date();
  const first = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const prevFirst = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
  const tomorrow = new Date(now.getTime() + 86_400_000);
  const [mtd, prev] = await Promise.all([charges(ymd(first), ymd(tomorrow)), charges(ymd(prevFirst), ymd(first))]);
  const daysInMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)).getUTCDate();
  return { fetchedAt: now.toISOString(), month: ymd(first).slice(0, 7), mtd, daysInMonth, dayOfMonth: now.getUTCDate(), prevMonth: ymd(prevFirst).slice(0, 7), prev };
}

export async function costView(force = false): Promise<CostView> {
  if (!process.env.VERCEL_ANALYTICS_TOKEN) return { configured: false };
  const row = await queryOne<{ value: VercelCost }>(`SELECT value FROM config WHERE key = $1`, [COST_KEY]);
  const cached = row?.value?.fetchedAt ? row.value : null;
  if (cached && !force && Date.parse(cached.fetchedAt) >= lastCycle()) return { configured: true, stale: false, ...cached };
  try {
    const fresh = await fetchCost();
    await query(`INSERT INTO config (key, value) VALUES ($1, $2::jsonb) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
      [COST_KEY, JSON.stringify(fresh)]);
    return { configured: true, stale: false, ...fresh };
  } catch (e) {
    const error = e instanceof Error ? e.message : "Vercel 비용을 가져오지 못했습니다";
    return cached ? { configured: true, stale: true, error, ...cached } : { configured: true, stale: true, error };
  }
}
