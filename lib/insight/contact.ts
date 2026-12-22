// 오늘의 팀 목표 — 연락 기록 (0055). 요약 화면에서 회원에게 연락한 결과를 남기고, 팀 미션 · 연속 기록을 센다.
//   남기기 · 연락처 보기: 팀원부터(뷰어 · Claude 연결은 못 함). 연락처를 열면 그 사실도 남는다(opened)
import { query, queryOne } from "../core/db";
import { viaClaude } from "../ai/claude-guard";
import type { SessionUser } from "../core/types";
import { PfError } from "./platform";
import { logAccess } from "../core/access-log";

export const CONTACT_KINDS = ["expiring", "budget", "convert", "unstarted", "idle_paid", "new", "other"] as const; // budget: 0070 · convert: 0074
export const CONTACT_RESULTS = ["done", "noanswer", "interested", "bought", "declined"] as const;

function mustAct(s: SessionUser) {
  if (s.role === "viewer" || viaClaude(s)) throw new PfError("연락 기록은 팀원이 화면에서 남깁니다.", 403);
}

export async function logContact(s: SessionUser, body: unknown) {
  mustAct(s);
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const pid = Number(b.pid);
  const kind = String(b.kind ?? "other"), result = String(b.result ?? "done");
  if (!Number.isInteger(pid) || pid <= 0) throw new PfError("회원 번호가 이상합니다.");
  if (!(CONTACT_KINDS as readonly string[]).includes(kind)) throw new PfError("연락 종류가 이상합니다.");
  if (!(CONTACT_RESULTS as readonly string[]).includes(result)) throw new PfError("결과가 이상합니다.");
  if (!(await queryOne(`SELECT 1 FROM pf_user WHERE id = $1`, [pid]))) throw new PfError("플랫폼 회원을 찾지 못했습니다.", 404);
  const mRaw = b.minutes;
  const minutes = mRaw === null || mRaw === undefined || mRaw === "" ? null : Number(mRaw);
  if (minutes !== null && (!Number.isInteger(minutes) || minutes < 0 || minutes > 600)) throw new PfError("응대 시간은 0~600분으로 적어 주세요.");
  const r = await queryOne<{ id: number }>(
    `INSERT INTO pf_contact (pid, kind, result, note, actor_id, minutes) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
    [pid, kind, result, String(b.note ?? "").slice(0, 300), s.id, minutes]);
  return { id: r!.id };
}

/** 연락처(이메일 전체) — 여는 것도 기록한다 */
export async function contactInfo(s: SessionUser, pid: number) {
  mustAct(s);
  const u = await queryOne<{ email: string; name: string }>(`SELECT data->>'email' AS email, data->>'name' AS name FROM pf_user WHERE id = $1`, [pid]);
  if (!u) throw new PfError("플랫폼 회원을 찾지 못했습니다.", 404);
  if (!u.email) throw new PfError(`아직 이메일이 없습니다(다음 수집부터 들어옵니다). 플랫폼 관리 화면에서 #${pid} 로 찾으세요.`, 404);
  await query(`INSERT INTO pf_contact (pid, kind, result, actor_id) VALUES ($1, 'other', 'opened', $2)`, [pid, s.id]);
  await logAccess(s.id, "email", { ref: pid, n: 1, full: true, strict: true }); // 기록 못 하면 열지 않는다
  return { email: u.email, name: u.name };
}

/** 팀 연락 현황 — 최근 60일 날짜별 건수 · 회원별 마지막 연락 · 이번 주 기여자 */
export async function contactStats() {
  const days = await query<{ d: string; n: number }>(
    `SELECT to_char((created_at AT TIME ZONE 'Asia/Seoul')::date, 'YYYY-MM-DD') AS d, count(*)::int AS n
       FROM pf_contact WHERE result <> 'opened' AND created_at > now() - interval '60 days' GROUP BY 1 ORDER BY 1`);
  const last = await query<{ pid: number; kind: string; result: string; at: string; who: string }>(
    `SELECT DISTINCT ON (c.pid) c.pid, c.kind, c.result, c.created_at::text AS at, a.display_name AS who
       FROM pf_contact c JOIN actor a ON a.id = c.actor_id
      WHERE c.result <> 'opened' AND c.created_at > now() - interval '60 days' ORDER BY c.pid, c.created_at DESC`);
  const week = await query<{ who: string; n: number }>(
    `SELECT a.display_name AS who, count(*)::int AS n FROM pf_contact c JOIN actor a ON a.id = c.actor_id
      WHERE c.result <> 'opened' AND c.created_at > date_trunc('week', now() AT TIME ZONE 'Asia/Seoul') AT TIME ZONE 'Asia/Seoul'
      GROUP BY 1 ORDER BY 2 DESC LIMIT 10`);
  // 예산 시즌 연락만 따로 — 다른 종류 연락이 마지막이어도 시즌 결과를 잃지 않게(시즌 92일 > 위 60일)
  const budget = await query<{ pid: number; result: string; at: string }>(
    `SELECT DISTINCT ON (pid) pid, result, created_at::text AS at FROM pf_contact
      WHERE kind = 'budget' AND result <> 'opened' AND created_at > now() - interval '120 days' ORDER BY pid, created_at DESC`);
  return { days, last, week, budget };
}

/**
 * 응대 시간 — 최근 30일 고객 응대(상담 뒤 연락 · 회원 연락)에 남긴 분의 합.
 *   분을 안 적은 기록도 건수로 센다(얼마나 비어 있는지 보이게).
 */
export async function supportStats() {
  const r = await queryOne<{ notes: number; note_min: number; note_logged: number; contacts: number; contact_min: number; contact_logged: number }>(
    `SELECT (SELECT count(*)::int FROM consult_note WHERE created_at > now() - interval '30 days') AS notes,
            (SELECT coalesce(sum(minutes), 0)::int FROM consult_note WHERE created_at > now() - interval '30 days') AS note_min,
            (SELECT count(minutes)::int FROM consult_note WHERE created_at > now() - interval '30 days') AS note_logged,
            (SELECT count(*)::int FROM pf_contact WHERE result <> 'opened' AND created_at > now() - interval '30 days') AS contacts,
            (SELECT coalesce(sum(minutes), 0)::int FROM pf_contact WHERE result <> 'opened' AND created_at > now() - interval '30 days') AS contact_min,
            (SELECT count(minutes)::int FROM pf_contact WHERE result <> 'opened' AND created_at > now() - interval '30 days') AS contact_logged`);
  const x = r ?? { notes: 0, note_min: 0, note_logged: 0, contacts: 0, contact_min: 0, contact_logged: 0 };
  return { records: x.notes + x.contacts, logged: x.note_logged + x.contact_logged, minutes: x.note_min + x.contact_min };
}
export type SupportStats = Awaited<ReturnType<typeof supportStats>>;
