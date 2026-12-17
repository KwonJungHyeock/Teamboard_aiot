// 고객 정보 접속기록 (0067 · 0068) — 누가 · 언제 · 어디서 · 무엇을 · 몇 건 봤나.
//   기록은 고치거나 지울 수 없다(DB 트리거). 보관 2년, 매달 내려받아 둔다.
//   실패하면 서버 로그에 남긴다. 전체 이메일 열기처럼 꼭 남아야 하는 것은 strict — 기록 못 하면 열지 않는다.
import { headers } from "next/headers";
import { query } from "@/lib/db";

import { ACCESS_LABEL, type AccessRow, type AccessWhat } from "@/lib/access-log-shared";
export { ACCESS_LABEL, type AccessRow, type AccessWhat };

/** 요청한 곳 — 첫 번째 x-forwarded-for(Vercel 이 채움) · 단말 200자 */
export function reqMeta(): { ip: string | null; ua: string | null } {
  try {
    const h = headers();
    const ip = (h.get("x-forwarded-for") ?? "").split(",")[0].trim() || h.get("x-real-ip") || null;
    return { ip: ip ? ip.slice(0, 64) : null, ua: (h.get("user-agent") ?? "").slice(0, 200) || null };
  } catch { return { ip: null, ua: null }; }
}

export async function logAccess(actorId: number, what: AccessWhat, o: { ref?: number | null; n?: number | null; full?: boolean; strict?: boolean } = {}) {
  const m = reqMeta();
  try {
    await query(
      `INSERT INTO pf_access_log (actor_id, what, ref, n, full_email, ip, ua) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [actorId, what, o.ref ?? null, o.n ?? null, !!o.full, m.ip, m.ua]);
  } catch (e) {
    console.error("[access-log] 기록 실패", what, e instanceof Error ? e.message : e);
    if (o.strict) throw e;
  }
}


/** 관리자 점검용 — 최근 90일 기록 300줄 + 30일 사람별 건수 */
export async function accessReview() {
  const rows = await query<AccessRow>(
    `SELECT l.id::int AS id, l.at::text AS at, coalesce(a.display_name, '#' || l.actor_id) AS who, l.what, l.ref, l.n, l.full_email AS full, l.ip
       FROM pf_access_log l LEFT JOIN actor a ON a.id = l.actor_id
      WHERE l.at > now() - interval '90 days' ORDER BY l.at DESC LIMIT 300`);
  const people = await query<{ who: string; what: AccessWhat; c: number; rows: number }>(
    `SELECT coalesce(a.display_name, '#' || l.actor_id) AS who, l.what, count(*)::int AS c, coalesce(sum(l.n), 0)::int AS rows
       FROM pf_access_log l LEFT JOIN actor a ON a.id = l.actor_id
      WHERE l.at > now() - interval '30 days' GROUP BY 1, 2 ORDER BY 1, 2`);
  return { rows, people };
}

/** 내려받기(2년) — CSV 문자열 */
export async function accessCsv() {
  const rows = await query<AccessRow & { ua: string | null }>(
    `SELECT l.id::int AS id, l.at::text AS at, coalesce(a.display_name, '#' || l.actor_id) AS who, l.what, l.ref, l.n, l.full_email AS full, l.ip, l.ua
       FROM pf_access_log l LEFT JOIN actor a ON a.id = l.actor_id
      WHERE l.at > now() - interval '2 years' ORDER BY l.at`);
  const esc = (v: unknown) => { const t = v === null || v === undefined ? "" : String(v); return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  const head = ["번호", "때", "누가", "무엇", "대상 번호", "건수", "전체 이메일", "접속지", "단말"];
  return "\uFEFF" + [head, ...rows.map((r) => [r.id, r.at, r.who, ACCESS_LABEL[r.what] ?? r.what, r.ref, r.n, r.full ? "예" : "", r.ip, r.ua])]
    .map((l) => l.map(esc).join(",")).join("\n");
}
