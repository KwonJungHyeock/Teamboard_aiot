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
  /** Vercel 프로젝트 이름 → 플랫폼 키트 번호들 (콘텐츠 원가 배분) */
  contentMap: Record<string, number[]>;
}
export const DEFAULT_SETTINGS: InsightSettings = { fx: 1400, fixed: [], prices: {}, adminGrantIsSale: false, renewPct: 30, contentMap: {} };

export async function getSettings(): Promise<InsightSettings> {
  const r = await queryOne<{ value: Partial<InsightSettings> }>(`SELECT value FROM config WHERE key = $1`, [SETTINGS_KEY]);
  return { ...DEFAULT_SETTINGS, ...(r?.value ?? {}) };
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
      .map(([k, v]) => [k.slice(0, 100), Array.isArray(v) ? v.map(Number).filter((x) => Number.isInteger(x) && x > 0).slice(0, 20) : []]));
  }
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
