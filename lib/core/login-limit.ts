// 로그인 시도 제한 (2026-12-21 레드팀 지적) — 비밀번호를 하나씩 대어 보는 시도를 늦춘다.
//   같은 이메일 15분 안 5번, 같은 주소 15분 안 20번 넘게 틀리면 그 15분이 지날 때까지 막는다.
//   이메일 쪽은 마지막 로그인 성공 뒤의 실패만 센다 — 본인이 들어오면 바로 풀린다.
//   막혀 있으면 비밀번호 검사(scrypt)도 돌리지 않는다 — 서버 시간을 태우는 공격도 같이 막는다.
//   **표가 없거나 DB 가 이상하면 막지 않는다(열어 둔다)** — 이 기능 때문에 팀이 못 들어오면 안 된다(B-29 §5).
import { createHash } from "node:crypto";
import { query } from "./db";

export const WINDOW_MIN = 15;
export const MAX_PER_EMAIL = 5;
export const MAX_PER_IP = 20;

const who = (email: string) => createHash("sha256").update(email.trim().toLowerCase()).digest("hex");
export function clientIp(req: Request): string {
  const f = req.headers.get("x-forwarded-for") ?? req.headers.get("x-real-ip") ?? "";
  return f.split(",")[0].trim().slice(0, 64);
}

/** 막혀 있으면 풀릴 때까지 남은 초, 아니면 0 */
export async function lockedFor(email: string, ip: string): Promise<number> {
  try {
    const rows = await query<{ n_who: number; n_ip: number; first_who: string | null; first_ip: string | null }>(
      `WITH w AS (
         SELECT f.at FROM login_fail f
         WHERE f.who = $1 AND f.at > now() - make_interval(mins => $3)
           AND f.at > coalesce((SELECT ac.last_login_at FROM account ac WHERE lower(ac.email) = lower($4)), '-infinity')
       ), i AS (
         SELECT f.at FROM login_fail f WHERE $2 <> '' AND f.ip = $2 AND f.at > now() - make_interval(mins => $3)
       )
       SELECT (SELECT count(*)::int FROM w) AS n_who, (SELECT count(*)::int FROM i) AS n_ip,
              (SELECT min(at)::text FROM w) AS first_who, (SELECT min(at)::text FROM i) AS first_ip`,
      [who(email), ip, WINDOW_MIN, email.trim()]);
    const r = rows[0];
    if (!r) return 0;
    const left = (first: string | null) => (first ? Math.max(1, Math.ceil((Date.parse(first) + WINDOW_MIN * 60_000 - Date.now()) / 1000)) : 0);
    let s = 0;
    if (r.n_who >= MAX_PER_EMAIL) s = Math.max(s, left(r.first_who));
    if (r.n_ip >= MAX_PER_IP) s = Math.max(s, left(r.first_ip));
    return s;
  } catch (err) {
    console.error(`[auth] 로그인 제한 확인 실패 — 막지 않고 넘김: ${err instanceof Error ? err.message : String(err)}`);
    return 0;
  }
}

export async function recordFail(email: string, ip: string): Promise<void> {
  try {
    await query(`INSERT INTO login_fail (who, ip) VALUES ($1, $2)`, [who(email), ip]);
  } catch (err) {
    console.error(`[auth] 로그인 실패 기록 못 함: ${err instanceof Error ? err.message : String(err)}`);
  }
}
