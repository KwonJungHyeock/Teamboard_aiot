// 웹 방문 (2026-12-15) — Vercel Web Analytics 로 학습 프로그램 · 플랫폼 화면의 방문자 · 페이지뷰를 본다.
//   토큰: 환경변수 VERCEL_ANALYTICS_TOKEN (Vercel 팀 토큰. 여기서는 조회만 한다)
//   팀: VERCEL_TEAM_ID 가 있으면 그것, 없으면 VERCEL_TEAM_SLUG(기본 eduino-labs-projects)
//   매일 새벽 4시(한국) 기준으로 하루 한 번 가져와 config 에 둔다(관리자는 「새로 가져오기」로 바로 갱신)
//   개인정보 없음 — 모두 합계(방문자 · 페이지뷰 · 경로 · 유입 · 기기 · 나라)
import { query, queryOne } from "../core/db";

const API = "https://api.vercel.com";
const CACHE_KEY = "platform_web_cache";
/**
 * 갱신 주기 — 매일 새벽 4시(한국). 플랫폼 수집기(04:00)와 맞춘다.
 * 마지막 04:00(KST) 뒤에 가져온 것이면 그대로 쓰고, 아니면 새로 가져온다. 04:20 예약 작업이 미리 받아 둔다.
 */
export function lastCycle(now = Date.now()): number {
  const k = new Date(now + 9 * 3_600_000);
  const at4 = Date.UTC(k.getUTCFullYear(), k.getUTCMonth(), k.getUTCDate(), 4) - 9 * 3_600_000;
  return at4 <= now ? at4 : at4 - 86_400_000;
}
const DAY = 86_400_000;

export interface WebRow { k: string; visitors: number; pageviews: number }
export interface WebProject {
  id: string; name: string; enabled: boolean; error?: string;
  v7?: { visitors: number; pageviews: number }; p7?: { visitors: number; pageviews: number };
  v30?: { visitors: number; pageviews: number };
  daily?: { d: string; visitors: number; pageviews: number }[];
  pages?: WebRow[]; refs?: WebRow[]; devices?: WebRow[]; countries?: WebRow[];
}
export interface WebData { fetchedAt: string; projects: WebProject[] }
export type WebView = { configured: false } | ({ configured: true; stale: boolean; error?: string } & WebData);

class VErr extends Error { constructor(public code: string, msg: string) { super(msg); } }

const team = () => (process.env.VERCEL_TEAM_ID ? `teamId=${encodeURIComponent(process.env.VERCEL_TEAM_ID)}`
  : `slug=${encodeURIComponent(process.env.VERCEL_TEAM_SLUG || "eduino-labs-projects")}`);

async function vget<T>(path: string): Promise<T> {
  const r = await fetch(`${API}${path}${path.includes("?") ? "&" : "?"}${team()}`, {
    headers: { Authorization: `Bearer ${process.env.VERCEL_ANALYTICS_TOKEN}` }, cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new VErr(j?.error?.code ?? String(r.status), j?.error?.message ?? `Vercel ${r.status}`);
  return j as T;
}

const ymd = (t: number) => new Date(t).toISOString().slice(0, 10);
type Count = { data: { visitors: number; pageviews: number } };
type Agg = { data: Record<string, string | number>[] };

async function oneProject(id: string, name: string): Promise<WebProject> {
  const now = Date.now(), today = ymd(now);
  const base = `/v1/query/web-analytics/visits`;
  const q = (extra: string) => `?projectId=${encodeURIComponent(id)}&${extra}`;
  try {
    const v7 = await vget<Count>(`${base}/count${q(`since=${ymd(now - 6 * DAY)}&until=${today}`)}`);
    const since30 = ymd(now - 29 * DAY);
    const agg = (by: string, limit: number) => vget<Agg>(`${base}/aggregate${q(`by=${by}&since=${since30}&until=${today}&limit=${limit}`)}`);
    const rows = (a: Agg, key: string): WebRow[] => a.data.map((r) => ({
      k: String(r[key] ?? ""), visitors: Number(r.visitors) || 0, pageviews: Number(r.pageviews) || 0,
    }));
    const [p7, v30, daily, pages, refs, devices, countries] = await Promise.all([
      vget<Count>(`${base}/count${q(`since=${ymd(now - 13 * DAY)}&until=${ymd(now - 7 * DAY)}`)}`),
      vget<Count>(`${base}/count${q(`since=${since30}&until=${today}`)}`),
      agg("day", 40), agg("requestPath", 10), agg("referrerHostname", 8), agg("deviceType", 6), agg("country", 6),
    ]);
    return {
      id, name, enabled: true, v7: v7.data, p7: p7.data, v30: v30.data,
      daily: daily.data.map((r) => ({ d: String(r.timestamp).slice(0, 10), visitors: Number(r.visitors) || 0, pageviews: Number(r.pageviews) || 0 })),
      pages: rows(pages, "requestPath"), refs: rows(refs, "referrerHostname"), devices: rows(devices, "deviceType"), countries: rows(countries, "country"),
    };
  } catch (e) {
    if (e instanceof VErr && e.code === "web_analytics_not_enabled") return { id, name, enabled: false };
    return { id, name, enabled: false, error: e instanceof Error ? e.message : "가져오지 못함" };
  }
}

async function fetchAll(): Promise<WebData> {
  const list = await vget<{ projects: { id: string; name: string }[] }>(`/v9/projects?limit=100`);
  // 업무관리 자신(teamboard-aiot)은 학습 프로그램이 아니라 뺀다
  const self = process.env.VERCEL_PROJECT_ID;
  list.projects = list.projects.filter((p) => p.id !== self && p.name !== "teamboard-aiot");
  const projects: WebProject[] = [];
  // 한꺼번에 몰아 묻지 않게 둘씩
  for (let i = 0; i < list.projects.length; i += 2)
    projects.push(...await Promise.all(list.projects.slice(i, i + 2).map((p) => oneProject(p.id, p.name))));
  projects.sort((a, b) => Number(b.enabled) - Number(a.enabled) || (b.v30?.visitors ?? 0) - (a.v30?.visitors ?? 0) || a.name.localeCompare(b.name));
  return { fetchedAt: new Date().toISOString(), projects };
}

/** 웹 방문 — 30분 안에 가져온 게 있으면 그것. force 면 바로 다시 */
export async function webView(force = false): Promise<WebView> {
  if (!process.env.VERCEL_ANALYTICS_TOKEN) return { configured: false };
  const row = await queryOne<{ value: WebData }>(`SELECT value FROM config WHERE key = $1`, [CACHE_KEY]);
  const cached = row?.value?.fetchedAt ? row.value : null;
  if (cached && !force && Date.parse(cached.fetchedAt) >= lastCycle()) return { configured: true, stale: false, ...cached };
  try {
    const fresh = await fetchAll();
    await query(`INSERT INTO config (key, value) VALUES ($1, $2::jsonb) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
      [CACHE_KEY, JSON.stringify(fresh)]);
    return { configured: true, stale: false, ...fresh };
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Vercel 에서 가져오지 못했습니다";
    if (cached) return { configured: true, stale: true, error: msg, ...cached };
    return { configured: true, stale: true, error: msg, fetchedAt: new Date().toISOString(), projects: [] };
  }
}
