// 오류 기록 (2026-12-21) — 화면이 멈춘 것 · 서버가 500 을 돌려준 것을 app_error 표에 남긴다.
//   · **기록은 덤이다** — 못 남겨도 던지지 않는다. 기록 때문에 원래 일이 깨지면 안 된다.
//   · 주소는 물음표 뒤를 뺀다(검색어 · 이메일이 실릴 수 있다). 글은 500자까지.
//   · 같은 오류(종류 · 주소 · 번호 · 글)는 하루 안에서 한 줄로 묶고 n 만 올린다.
//   · 한 사람이 1분에 30줄 넘게 새로 쓰지 못한다(고장 난 화면이 되풀이해 보내는 것 막기).
import { query } from "./db";

export type ErrorSource = "screen" | "api";
const PER_MIN = 30;

export function cleanPath(p: unknown): string {
  if (typeof p !== "string") return "";
  return p.split(/[?#]/)[0].slice(0, 200);
}
const cut = (s: unknown, n: number) => (typeof s === "string" ? s : s == null ? "" : String(s)).slice(0, n);

export async function recordError(e: { source: ErrorSource; actorId?: number | null; path?: unknown; message?: unknown; digest?: unknown }): Promise<void> {
  try {
    const path = cleanPath(e.path), message = cut(e.message, 500), digest = cut(e.digest, 64), actor = e.actorId ?? null;
    const bumped = await query<{ id: number }>(
      `UPDATE app_error SET n = n + 1, last_at = now()
        WHERE id = (SELECT id FROM app_error
                     WHERE source = $1 AND path = $2 AND digest = $3 AND message = $4 AND last_at > now() - interval '1 day'
                     ORDER BY last_at DESC LIMIT 1)
        RETURNING id`, [e.source, path, digest, message]);
    if (bumped.length) return;
    await query(
      `INSERT INTO app_error (source, actor_id, path, message, digest)
       SELECT $1, $2, $3, $4, $5
        WHERE (SELECT count(*) FROM app_error WHERE actor_id IS NOT DISTINCT FROM $2 AND at > now() - interval '1 minute') < $6`,
      [e.source, actor, path, message, digest, PER_MIN]);
  } catch (err) {
    console.error(`[app-error] 기록 못 함: ${err instanceof Error ? err.message : String(err)}`);
  }
}

export interface ErrorRow { source: ErrorSource; path: string; message: string; n: number; lastAt: string }
export interface ErrorSummary { days: number; screen: number; api: number; rows: ErrorRow[] }

/** 지난 days 일 — 종류별 횟수(n 합)와 마지막으로 난 순서의 줄들. 설정 화면의 「오류 기록」이 쓴다 */
export async function listErrors(days: number, limit: number): Promise<ErrorSummary> {
  const [sum] = await query<{ screen: number; api: number }>(
    `SELECT coalesce(sum(n) FILTER (WHERE source = 'screen'), 0)::int AS screen,
            coalesce(sum(n) FILTER (WHERE source = 'api'), 0)::int AS api
       FROM app_error WHERE last_at > now() - make_interval(days => $1)`, [days]);
  const rows = await query<ErrorRow>(
    `SELECT source, path, message, n, to_char(last_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "lastAt"
       FROM app_error WHERE last_at > now() - make_interval(days => $1)
      ORDER BY last_at DESC LIMIT $2`, [days, limit]);
  return { days, screen: sum?.screen ?? 0, api: sum?.api ?? 0, rows };
}
