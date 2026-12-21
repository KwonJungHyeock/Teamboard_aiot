// 회의실 — 서버 쪽 (0038_meeting.sql).
//
// ── 실시간은 「짧게 자주 묻기」다 ──────────────────────────────────
//
// 앱에는 웹소켓이 없다(Vercel 함수). 영상 · 화면 공유는 Jitsi 가 실시간으로 하고,
// 우리 쪽(안건 · 링크 · 결정 · 참석)은 화면이 2.5초마다 묻고 그때 「여기 있다」를 남긴다.
// 사람 넷이 회의하는 데 이 정도면 충분하다 — 끝나면 묻는 것도 끝난다.
//
// ── 누가 무엇을 하나 ─────────────────────────────────────────────
//   · 팀원 누구나 회의를 열고, 들어오고, 안건 · 링크 · 결정 · 할 일을 올리고, 찬성한다
//   · 결정 확정 · 회의 끝내기는 **연 사람이나 팀장**만 — 끝내면 회의록이 굳는다
//   · 끝난 회의는 읽기만 된다(고치는 길이 없다)
//   · 이름 고치기 · 지우기(소프트)는 연 사람이나 팀장 — 실수로 연 회의를 치운다(2026-12 점검)
//   · 몇 시간 아무도 없는 열린 회의는 저절로 끝난다(목록을 읽을 때 · 아침 작업 runDailyMeetingCleanup)
//   · 끝나면 「문서 › 회의록」에 결정 · 할 일 · 본문 페이지를 만든다(lib/docs/index.ts createMeetingDoc)
import { randomBytes, randomUUID } from "node:crypto";
import { query, queryOne } from "../core/db";
import { safeName, WORKLOG_TYPES } from "../files/blob";
import { ensureCategory } from "../report/worklog";
import { createMeetingDoc } from "../docs";
import { createNotification } from "../activity/inbox";
import { notify as pushNotify } from "../activity/push";

export type ItemKind = "agenda" | "link" | "decision" | "action" | "note";
export const ITEM_KINDS: ItemKind[] = ["agenda", "link", "decision", "action", "note"];

/** 이 시간 안에 「여기 있다」를 보낸 사람만 「지금 들어와 있음」 */
export const PRESENT_SECONDS = 20;
/** 이만큼 아무도 「여기 있다」를 안 보낸 열린 회의는 저절로 끝낸다 */
export const STALE_HOURS = 3;

export class MeetingError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

export interface MeetingSummary {
  id: number; title: string; status: "live" | "ended"; startedAt: string; endedAt: string | null;
  startedBy: string; startedById: number; present: number; attendees: number; decisions: number; actions: number;
  docPageId: number | null;
}
/** 0044 — 채팅 · 파일까지 포함한 항목 종류(올리기는 각자의 함수로만) */
export type AnyKind = ItemKind | "chat" | "file";
export interface MeetingItem {
  id: number; kind: AnyKind; body: string; url: string | null; meta: Record<string, unknown>;
  createdBy: string; createdById: number; createdAt: string;
}
export interface Attendee { id: number; name: string; present: boolean; joinedAt: string }
export interface MeetingDetail {
  id: number; title: string; status: "live" | "ended"; room: string; startedAt: string; endedAt: string | null;
  startedById: number; startedBy: string; items: MeetingItem[]; attendees: Attendee[]; minutes: unknown;
  /** 0045 — 함께 쓰는 회의록 본문. rev 는 저장할 때 「내가 본 판」으로 돌려준다 */
  notes: MeetingNotes;
  /** 0049 — 지금 모두가 함께 보는 자료(파일 · 링크). 없으면 null */
  present: { itemId: number; by: string; byId: number; at: string } | null;
  /** 0060 — 끝날 때 만든 「문서 › 회의록」 페이지 · 저절로 끝났는가 */
  docPageId: number | null; endedAuto: boolean;
  /** 3차 — 같은 이름의 지난 회의에서 아직 안 끝난 할 일(업무 상태를 그때그때 읽는다). 열린 회의에만 */
  carry: CarryOver | null;
}
export interface CarryOver {
  meetingId: number; startedAt: string;
  items: { body: string; who: string | null; taskId: number | null; status: string }[];
}
export interface MeetingNotes { body: string; rev: number; by: string | null; at: string | null }

/** Jitsi 방 이름 — 추측 못 하게. 공개 Jitsi 서버에서 방 이름이 곧 열쇠다 */
function roomName(): string {
  return `aiot-robot-${randomBytes(10).toString("hex")}`;
}

export function jitsiDomain(): string {
  const d = (process.env.JITSI_DOMAIN ?? "meet.jit.si").trim();
  return /^[a-z0-9.-]+$/i.test(d) ? d : "meet.jit.si";
}

/**
 * 회의 목록 — 열린 회의는 늘, 지난 회의는 최근 것부터 `limit` 개씩.
 *   q      회의 이름 낱말(띄어 쓰면 모두 들어간 것) 또는 날짜(2026-12-15 · 12-15 · 12.15)
 *   before 「더 보기」 — 이 시각보다 앞에 연 회의
 * 읽을 때 먼저 오래 빈 열린 회의를 끝낸다(가볍다: 대상이 없으면 한 번 묻고 끝).
 */
export async function listMeetings(): Promise<MeetingSummary[]> {
  return (await searchMeetings()).meetings;
}
export async function searchMeetings(opts: { q?: unknown; before?: unknown; limit?: number } = {}): Promise<{ meetings: MeetingSummary[]; more: boolean }> {
  await endStaleMeetings().catch(() => 0);
  const limit = Math.min(Math.max(opts.limit ?? 40, 1), 100);
  const params: unknown[] = [];
  const conds: string[] = [];
  const raw = String(opts.q ?? "").trim().slice(0, 80);
  for (const w of raw.split(/\s+/).filter(Boolean).slice(0, 5)) {
    const d = w.match(/^(?:(\d{4})[-.])?(\d{1,2})[-.](\d{1,2})$/);
    if (d) {
      params.push(`${d[1] ? `${d[1]}-` : "%"}${d[2].padStart(2, "0")}-${d[3].padStart(2, "0")}`);
      conds.push(`to_char(m.started_at AT TIME ZONE 'Asia/Seoul', 'YYYY-MM-DD') LIKE $${params.length}`);
    } else {
      params.push(`%${w.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
      conds.push(`m.title ILIKE $${params.length}`);
    }
  }
  const before = typeof opts.before === "string" && /^\d{4}-\d{2}-\d{2}[ T][\d:.]+(Z|[+-]\d\d(:?\d\d)?)?$/.test(opts.before) ? opts.before : null;
  if (before) { params.push(before); conds.push(`m.status = 'ended' AND m.started_at < $${params.length}::timestamptz`); }
  params.push(limit + 1);
  const rows = await query<{
    id: number; title: string; status: "live" | "ended"; started_at: string; ended_at: string | null;
    started_by: string; started_by_id: number; present: string; attendees: string; decisions: string; actions: string; doc_page_id: number | null;
  }>(
    `SELECT m.id, m.title, m.status, m.started_at::text, m.ended_at::text, a.display_name AS started_by, m.started_by AS started_by_id,
            (SELECT count(*) FROM meeting_attendee x WHERE x.meeting_id = m.id
               AND x.last_seen_at > now() - interval '${PRESENT_SECONDS} seconds') AS present,
            (SELECT count(*) FROM meeting_attendee x WHERE x.meeting_id = m.id) AS attendees,
            (SELECT count(*) FROM meeting_item i WHERE i.meeting_id = m.id AND i.is_active
               AND i.kind = 'decision' AND i.meta ? 'decidedAt') AS decisions,
            (SELECT count(*) FROM meeting_item i WHERE i.meeting_id = m.id AND i.is_active AND i.kind = 'action') AS actions,
            m.doc_page_id
       FROM meeting m JOIN actor a ON a.id = m.started_by
      WHERE m.is_active ${conds.length ? `AND ${conds.join(" AND ")}` : ""}
      ORDER BY (m.status = 'live') DESC, m.started_at DESC
      LIMIT $${params.length}`,
    params
  );
  return {
    more: rows.length > limit,
    meetings: rows.slice(0, limit).map((r) => ({
      id: r.id, title: r.title, status: r.status, startedAt: r.started_at, endedAt: r.ended_at, startedBy: r.started_by, startedById: r.started_by_id,
      present: Number(r.present), attendees: Number(r.attendees), decisions: Number(r.decisions), actions: Number(r.actions), docPageId: r.doc_page_id,
    })),
  };
}

export async function startMeeting(actorId: number, rawTitle: unknown): Promise<number> {
  const title = String(rawTitle ?? "").trim().slice(0, 120);
  if (!title) throw new MeetingError("회의 이름을 적어 주세요.");
  const row = await queryOne<{ id: number }>(
    `INSERT INTO meeting (title, room, started_by) VALUES ($1, $2, $3) RETURNING id`,
    [title, roomName(), actorId]
  );
  await heartbeat(row!.id, actorId);
  return row!.id;
}

/**
 * 「회의가 시작됐습니다」 — 앱 알림(종 모양)과 기기 알림을 함께. 연 사람은 빼고, 같은 회의는 한 번만.
 * `to` 가 없으면 팀 전원(예약 회의는 참석자만).
 */
export async function notifyMeetingStarted(id: number, actorId: number, actorName: string, to?: number[]): Promise<void> {
  const m = await queryOne<{ title: string }>(`SELECT title FROM meeting WHERE id = $1`, [id]);
  if (!m) return;
  const people = to ?? (await query<{ id: number }>(`SELECT id FROM actor WHERE type = 'human' AND is_active`)).map((r) => r.id);
  const others = Array.from(new Set(people)).filter((x) => x !== actorId);
  const who = actorName.replace(/ \(Claude\)$/, "");
  for (const u of others) {
    await createNotification({ userId: u, type: "share", refType: "meeting", refId: id, actorId,
      snippet: `회의 시작 · 「${m.title}」 — ${who} 님이 열었습니다`, dedupeKey: `meeting-start-${id}` }).catch(() => "skipped");
  }
  await pushNotify(others, "meeting", {
    title: `회의가 열렸습니다 — ${m.title.slice(0, 60)}`,
    body: `${who} 님이 열었습니다. 눌러서 들어가기`, url: `/v3/room/${id}`, tag: `meeting-${id}`,
  });
}

/**
 * 회의 예약(일정 is_meeting)으로 회의 열기 — 이미 열린 회의가 있으면 그것. 끝났거나 없으면 새로 연다.
 * 둘이 동시에 눌러도 회의가 둘 생기지 않게: 새 회의를 만든 뒤 예약에 붙이고, 남이 먼저 붙였으면 내 것은 치운다.
 */
export async function startReservedMeeting(eventId: number, actorId: number, actorName: string): Promise<{ id: number; started: boolean }> {
  const ev = await queryOne<{ title: string; meeting_id: number | null; is_meeting: boolean; live: boolean | null; agenda: string | null }>(
    `SELECT e.title, e.meeting_id, e.is_meeting, (m.status = 'live' AND m.is_active) AS live, e.agenda
       FROM event e LEFT JOIN meeting m ON m.id = e.meeting_id WHERE e.id = $1 AND e.is_active`, [eventId]);
  if (!ev || !ev.is_meeting) throw new MeetingError("회의 예약을 찾을 수 없습니다.", 404);
  if (ev.meeting_id && ev.live) { await heartbeat(ev.meeting_id, actorId); return { id: ev.meeting_id, started: false }; }
  const id = await startMeeting(actorId, ev.title);
  const won = await queryOne<{ id: number }>(
    `UPDATE event SET meeting_id = $2 WHERE id = $1 AND meeting_id IS NOT DISTINCT FROM $3 RETURNING id`, [eventId, id, ev.meeting_id]);
  if (!won) {
    await query(`UPDATE meeting SET is_active = false, status = 'ended', ended_at = now() WHERE id = $1`, [id]);
    const cur = await queryOne<{ meeting_id: number }>(`SELECT meeting_id FROM event WHERE id = $1`, [eventId]);
    if (cur?.meeting_id) { await heartbeat(cur.meeting_id, actorId); return { id: cur.meeting_id, started: false }; }
    throw new MeetingError("회의를 열지 못했습니다. 다시 눌러 주세요.", 409);
  }
  // 예약에 적어 둔 안건 → 안건 줄(2026-12 3차). 한 줄이 안 들어가도 회의는 연다
  for (const line of (ev.agenda ?? "").split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 20)) {
    await addItem(id, actorId, { kind: "agenda", body: line }).catch(() => 0);
  }
  const people = (await query<{ actor_id: number }>(
    `SELECT actor_id FROM event_participant WHERE event_id = $1 AND is_active`, [eventId])).map((r) => r.actor_id);
  // 참석자가 「연 사람」뿐이면 알릴 사람이 없다 — 그때는 팀 전원(예약 창 안내 「안 고르면 팀 전원」과 같게, 2026-12-18)
  await notifyMeetingStarted(id, actorId, actorName, people.some((x) => x !== actorId) ? people : undefined).catch(() => {});
  return { id, started: true };
}

/** 이름 고치기 — 연 사람이나 팀장. 끝난 회의도 고친다(회의록 제목도 같이) */
export async function renameMeeting(id: number, actorId: number, isLead: boolean, rawTitle: unknown): Promise<void> {
  const title = String(rawTitle ?? "").trim().slice(0, 120);
  if (!title) throw new MeetingError("회의 이름을 적어 주세요.");
  const m = await queryOne<{ started_by: number }>(`SELECT started_by FROM meeting WHERE id = $1 AND is_active`, [id]);
  if (!m) throw new MeetingError("회의를 찾을 수 없습니다.", 404);
  if (!(m.started_by === actorId || isLead)) throw new MeetingError("이름은 회의를 연 사람이나 팀장이 고칩니다.", 403);
  await query(`UPDATE meeting SET title = $2,
                 minutes = CASE WHEN minutes IS NULL THEN NULL ELSE jsonb_set(minutes, '{title}', to_jsonb($2::text)) END
                WHERE id = $1`, [id, title]);
}

/** 지우기(소프트) — 연 사람이나 팀장. 목록 · 결정 찾기에서 빠진다. 열린 회의면 함께 닫는다 */
export async function deleteMeeting(id: number, actorId: number, isLead: boolean): Promise<void> {
  const m = await queryOne<{ started_by: number }>(`SELECT started_by FROM meeting WHERE id = $1 AND is_active`, [id]);
  if (!m) throw new MeetingError("회의를 찾을 수 없습니다.", 404);
  if (!(m.started_by === actorId || isLead)) throw new MeetingError("회의를 연 사람이나 팀장만 지울 수 있습니다.", 403);
  await query(`UPDATE meeting SET is_active = false,
                 status = 'ended', ended_at = COALESCE(ended_at, now()) WHERE id = $1`, [id]);
}

/** 되살리기 — 지우기 「되돌리기」 */
export async function restoreMeeting(id: number, actorId: number, isLead: boolean): Promise<void> {
  const m = await queryOne<{ started_by: number }>(`SELECT started_by FROM meeting WHERE id = $1 AND NOT is_active`, [id]);
  if (!m) throw new MeetingError("되살릴 회의가 없습니다.", 404);
  if (!(m.started_by === actorId || isLead)) throw new MeetingError("회의를 연 사람이나 팀장만 되살립니다.", 403);
  await query(`UPDATE meeting SET is_active = true WHERE id = $1`, [id]);
}

export async function getMeeting(id: number): Promise<MeetingDetail | null> {
  const m = await queryOne<{
    id: number; title: string; status: "live" | "ended"; room: string; started_at: string; ended_at: string | null;
    started_by: number; starter: string; minutes: unknown;
    notes: string; notes_rev: number; notes_who: string | null; notes_at: string | null;
    present_item_id: number | null; present_by: number | null; present_who: string | null; present_at: string | null;
    doc_page_id: number | null; ended_auto: boolean;
  }>(
    `SELECT m.id, m.title, m.status, m.room, m.started_at::text, m.ended_at::text, m.started_by, m.doc_page_id, m.ended_auto,
            a.display_name AS starter, m.minutes, m.notes, m.notes_rev, n.display_name AS notes_who, m.notes_at::text,
            m.present_item_id, m.present_by, p.display_name AS present_who, m.present_at::text
       FROM meeting m JOIN actor a ON a.id = m.started_by LEFT JOIN actor n ON n.id = m.notes_by
       LEFT JOIN actor p ON p.id = m.present_by WHERE m.id = $1 AND m.is_active`,
    [id]
  );
  if (!m) return null;
  const items = await query<{
    id: number; kind: AnyKind; body: string; url: string | null; meta: Record<string, unknown>;
    created_by: number; who: string; created_at: string;
  }>(
    `SELECT i.id, i.kind, i.body, i.url, i.meta, i.created_by, a.display_name AS who, i.created_at::text
       FROM meeting_item i JOIN actor a ON a.id = i.created_by
      WHERE i.meeting_id = $1 AND i.is_active
      ORDER BY i.kind, i.position, i.id`,
    [id]
  );
  const att = await query<{ id: number; name: string; present: boolean; joined_at: string }>(
    `SELECT x.actor_id AS id, a.display_name AS name, x.joined_at::text,
            (x.last_seen_at > now() - interval '${PRESENT_SECONDS} seconds') AS present
       FROM meeting_attendee x JOIN actor a ON a.id = x.actor_id
      WHERE x.meeting_id = $1 ORDER BY x.joined_at`,
    [id]
  );
  return {
    id: m.id, title: m.title, status: m.status, room: m.room, startedAt: m.started_at, endedAt: m.ended_at,
    startedById: m.started_by, startedBy: m.starter, minutes: m.minutes, docPageId: m.doc_page_id, endedAuto: m.ended_auto,
    notes: { body: m.notes ?? "", rev: m.notes_rev ?? 0, by: m.notes_who, at: m.notes_at },
    // 띄운 항목을 내렸으면 함께 보기도 끝난 것으로 본다. 끝난 회의는 함께 보지 않는다
    present: m.status === "live" && m.present_item_id && items.some((i) => i.id === m.present_item_id)
      ? { itemId: m.present_item_id, by: m.present_who ?? "", byId: m.present_by ?? 0, at: m.present_at ?? "" } : null,
    items: items.map((i) => ({ id: i.id, kind: i.kind, body: i.body, url: i.url, meta: i.meta ?? {},
      createdBy: i.who, createdById: i.created_by, createdAt: i.created_at })),
    attendees: att.map((a) => ({ id: a.id, name: a.name, present: m.status === "live" && !!a.present, joinedAt: a.joined_at })),
    carry: m.status === "live" ? await carryOver(m.id, m.started_at, m.title).catch(() => null) : null,
  };
}

/**
 * 지난 회의에서 넘어온 할 일(2026-12 3차) — 같은 이름(앞뒤 빈칸 · 대소문자 무시)으로 앞서 끝난 회의 하나를 보고,
 * 그 회의의 할 일 중 아직 안 끝난 것. 업무로 등록된 할 일은 업무 상태(완료 · 중단이면 끝)로, 아니면 회의에서 체크했는지로 본다.
 */
async function carryOver(id: number, startedAt: string, title: string): Promise<CarryOver | null> {
  const prev = await queryOne<{ id: number; started_at: string }>(
    `SELECT id, started_at::text FROM meeting
      WHERE is_active AND status = 'ended' AND id <> $1 AND started_at < $2::timestamptz AND lower(btrim(title)) = lower(btrim($3))
      ORDER BY started_at DESC LIMIT 1`, [id, startedAt, title]);
  if (!prev) return null;
  const rows = await query<{ body: string; meta: Record<string, unknown> | null; task_id: number | null; task_status: string | null; who: string | null }>(
    `SELECT i.body, i.meta, t.id AS task_id, t.status AS task_status, ac.display_name AS who
       FROM meeting_item i
       LEFT JOIN task t ON t.is_active AND t.id = CASE WHEN (i.meta->>'taskId') ~ '^[0-9]+$' THEN (i.meta->>'taskId')::int END
       LEFT JOIN actor ac ON ac.id = COALESCE(t.assignee_id, CASE WHEN (i.meta->>'assigneeId') ~ '^[0-9]+$' THEN (i.meta->>'assigneeId')::int END)
      WHERE i.meeting_id = $1 AND i.kind = 'action' AND i.is_active
      ORDER BY i.position, i.id`, [prev.id]);
  const items = rows
    .filter((r) => (r.task_id ? !["done", "dropped"].includes(r.task_status ?? "") : !r.meta?.done))
    .map((r) => ({ body: r.body, who: r.who, taskId: r.task_id, status: r.task_id ? r.task_status ?? "todo" : "open" }));
  return items.length ? { meetingId: prev.id, startedAt: prev.started_at, items } : null;
}

async function liveOrThrow(id: number): Promise<{ started_by: number }> {
  const m = await queryOne<{ status: string; started_by: number }>(`SELECT status, started_by FROM meeting WHERE id = $1 AND is_active`, [id]);
  if (!m) throw new MeetingError("회의를 찾을 수 없습니다.", 404);
  if (m.status !== "live") throw new MeetingError("끝난 회의입니다. 회의록만 볼 수 있어요.", 409);
  return m;
}

/** 「여기 있다」 — 끝난 회의에는 남기지 않는다 */
export async function heartbeat(id: number, actorId: number): Promise<void> {
  await query(
    `INSERT INTO meeting_attendee (meeting_id, actor_id)
     SELECT $1, $2 WHERE EXISTS (SELECT 1 FROM meeting WHERE id = $1 AND status = 'live' AND is_active)
     ON CONFLICT (meeting_id, actor_id) DO UPDATE SET last_seen_at = now()`,
    [id, actorId]
  );
}

function cleanUrl(raw: unknown): string | null {
  const s = String(raw ?? "").trim();
  if (!s) return null;
  try {
    const u = new URL(s);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    return u.toString().slice(0, 1000);
  } catch { return null; }
}

export async function addItem(id: number, actorId: number, input: { kind?: unknown; body?: unknown; url?: unknown; meta?: unknown }): Promise<number> {
  await liveOrThrow(id);
  const kind = String(input.kind ?? "") as ItemKind;
  if (!ITEM_KINDS.includes(kind)) throw new MeetingError("항목 종류가 올바르지 않습니다.");
  let url: string | null = null;
  let body = String(input.body ?? "").trim().slice(0, 1000);
  if (kind === "link") {
    url = cleanUrl(input.url ?? input.body);
    if (!url) throw new MeetingError("http 나 https 로 시작하는 링크를 붙여 주세요.");
    if (!body || body === url) body = url.replace(/^https?:\/\//, "").slice(0, 200);
  }
  if (!body) throw new MeetingError("내용이 비었습니다.");
  const meta: Record<string, unknown> = {};
  // 결정은 올리는 순간 결정(2026-12-18, 옛 제안 → 확정 두 단계 걷음). 예전에 남은 「제안」은 그대로 두고 확정 단추로 끝낸다
  if (kind === "decision") { meta.votes = [actorId]; meta.decidedAt = new Date().toISOString(); }
  if (kind === "action" && input.meta && typeof input.meta === "object") {
    const m = input.meta as Record<string, unknown>;
    if (Number.isInteger(Number(m.assigneeId)) && Number(m.assigneeId) > 0) meta.assigneeId = Number(m.assigneeId);
    if (typeof m.due === "string" && /^\d{4}-\d{2}-\d{2}$/.test(m.due)) meta.due = m.due;
  }
  const row = await queryOne<{ id: number }>(
    `INSERT INTO meeting_item (meeting_id, kind, body, url, meta, created_by, position)
     VALUES ($1, $2, $3, $4, $5::jsonb, $6,
             (SELECT coalesce(max(position), 0) + 1 FROM meeting_item WHERE meeting_id = $1 AND kind = $2))
     RETURNING id`,
    [id, kind, body, url, JSON.stringify(meta), actorId]
  );
  await heartbeat(id, actorId);
  return row!.id;
}

/**
 * 항목 바꾸기 — 하는 일이 정해져 있다(아무 칸이나 고치는 길을 열지 않는다).
 *   toggle  안건 끝냄/되돌림
 *   vote    결정에 찬성 / 찬성 거두기
 *   decide  결정 확정 — 연 사람 · 팀장만, 확정되면 찬성도 굳는다
 *   task    할 일에 만든 업무 번호를 단다(업무는 화면이 /api/tasks 로 만든다)
 *   remove  내리기 — 올린 사람 · 연 사람 · 팀장
 */
export async function updateItem(id: number, itemId: number, actorId: number, isLead: boolean,
  input: { op?: unknown; taskId?: unknown }): Promise<void> {
  const m = await liveOrThrow(id);
  const it = await queryOne<{ kind: ItemKind; meta: Record<string, unknown>; created_by: number }>(
    `SELECT kind, meta, created_by FROM meeting_item WHERE id = $1 AND meeting_id = $2 AND is_active`, [itemId, id]
  );
  if (!it) throw new MeetingError("항목을 찾을 수 없습니다.", 404);
  const meta = { ...(it.meta ?? {}) };
  const op = String(input.op ?? "");
  const host = m.started_by === actorId || isLead;
  if (op === "toggle" && it.kind === "agenda") {
    meta.done = !meta.done;
  } else if (op === "vote" && it.kind === "decision") {
    if (meta.decidedAt) throw new MeetingError("이미 확정된 결정입니다.", 409);
    const votes = new Set(Array.isArray(meta.votes) ? (meta.votes as number[]) : []);
    if (votes.has(actorId)) votes.delete(actorId); else votes.add(actorId);
    meta.votes = Array.from(votes);
  } else if (op === "decide" && it.kind === "decision") {
    if (!host) throw new MeetingError("결정 확정은 회의를 연 사람이나 팀장이 합니다.", 403);
    meta.decidedAt = new Date().toISOString();
  } else if (op === "task" && it.kind === "action") {
    const t = Number(input.taskId);
    if (!Number.isInteger(t) || t <= 0) throw new MeetingError("업무 번호가 올바르지 않습니다.");
    meta.taskId = t;
  } else if (op === "check" && it.kind === "action") {
    meta.done = !meta.done;   // 2026-10 리디자인 — 할 일 체크
  } else if (op === "remove") {
    if (!(host || it.created_by === actorId)) throw new MeetingError("올린 사람이나 회의를 연 사람이 내릴 수 있습니다.", 403);
    await query(`UPDATE meeting_item SET is_active = false, updated_at = now() WHERE id = $1`, [itemId]);
    return;
  } else {
    throw new MeetingError("할 수 없는 일입니다.");
  }
  await query(`UPDATE meeting_item SET meta = $2::jsonb, updated_at = now() WHERE id = $1`, [itemId, JSON.stringify(meta)]);
  await heartbeat(id, actorId);
}

/**
 * 회의 끝내기 — 회의록을 굳히고, 참석자 각자의 업무기록에 한 줄씩 남긴다(카테고리 「회의」).
 * 그리고 「문서 › 회의록」에 페이지를 하나 만든다. 끝낸 뒤에는 회의 항목이 안 바뀐다.
 * 돌려주는 값: 만든 문서 페이지 번호(못 만들었으면 null)
 */
export async function endMeeting(id: number, actorId: number, isLead: boolean): Promise<{ docPageId: number | null }> {
  const m = await liveOrThrow(id);
  if (!(m.started_by === actorId || isLead)) throw new MeetingError("회의 끝내기는 연 사람이나 팀장이 합니다.", 403);
  return finishMeeting(id, actorId, false);
}

/** 끝내기 본체 — 사람이 끝내든(actorId) 저절로 끝나든(auto) 같은 일을 한다. 둘이 동시에 끝내도 한 번만 */
async function finishMeeting(id: number, actorId: number, auto: boolean): Promise<{ docPageId: number | null }> {
  const d = await getMeeting(id);
  if (!d) throw new MeetingError("회의를 찾을 수 없습니다.", 404);
  const of = (k: AnyKind) => d.items.filter((i) => i.kind === k);
  const decided = of("decision").filter((i) => i.meta.decidedAt);
  const names = new Map(d.attendees.map((a) => [a.id, a.name]));
  const minutes = {
    title: d.title, startedAt: d.startedAt, endedAt: new Date().toISOString(),
    attendees: d.attendees.map((a) => a.name),
    agenda: of("agenda").map((i) => ({ body: i.body, done: !!i.meta.done })),
    decisions: decided.map((i) => ({ body: i.body, votes: Array.isArray(i.meta.votes) ? (i.meta.votes as number[]).length : 0 })),
    openProposals: of("decision").filter((i) => !i.meta.decidedAt).map((i) => i.body),
    actions: of("action").map((i) => ({ body: i.body, taskId: (i.meta.taskId as number | undefined) ?? null,
      due: (i.meta.due as string | undefined) ?? null, assigneeId: (i.meta.assigneeId as number | undefined) ?? null, done: !!i.meta.done })),
    links: [...of("link").map((i) => ({ body: i.body, url: i.url })),
            ...of("file").map((i) => ({ body: i.body, url: `/api/meetings/${id}/files/${i.id}` }))],
    notes: of("note").map((i) => i.body),
  };
  const ended = await queryOne<{ id: number }>(
    `UPDATE meeting SET status = 'ended', ended_at = $3::timestamptz, minutes = $2::jsonb, ended_auto = $4
      WHERE id = $1 AND status = 'live' RETURNING id`,
    // 저절로 끝나면 끝난 때 = 마지막으로 누가 있던 때(아침에 끝내도 회의 시간이 밤새 늘지 않게)
    [id, JSON.stringify(minutes), auto ? await lastSeen(id) : new Date().toISOString(), auto]
  );
  if (!ended) return { docPageId: d.docPageId };   // 둘이 동시에 끝내면 한 번만
  // 참석자 각자의 업무기록에 한 줄 — 회의는 했는데 기록이 비면 월간 정리에서 빠진다
  const line = `회의 「${d.title}」 · 결정 ${minutes.decisions.length} · 할 일 ${minutes.actions.length}`.slice(0, 2000);
  for (const a of d.attendees) {
    const cat = await ensureCategory(a.id, "회의");
    await query(
      `INSERT INTO work_log (owner_actor_id, body, category_id) VALUES ($1, $2, $3)`,
      [a.id, line, cat.id]
    );
  }
  // 「문서 › 회의록」 페이지 — 실패해도 회의 끝내기는 막지 않는다(회의 화면의 기록은 그대로 남는다)
  let docPageId: number | null = null;
  try {
    const who = async (aid: number | null) => aid ? names.get(aid) ?? (await queryOne<{ n: string }>(`SELECT display_name AS n FROM actor WHERE id = $1`, [aid]))?.n ?? "" : "";
    const acts = [];
    for (const a of minutes.actions) acts.push({ body: a.body, who: await who(a.assigneeId), due: a.due, taskId: a.taskId, done: a.done });
    docPageId = await createMeetingDoc(auto ? d.startedById : actorId, {
      meetingId: id, title: d.title, startedAt: d.startedAt, endedAt: minutes.endedAt, attendees: minutes.attendees,
      agenda: minutes.agenda, decisions: minutes.decisions.map((x) => x.body), proposals: minutes.openProposals,
      actions: acts, links: minutes.links, notes: d.notes.body,
    });
    await query(`UPDATE meeting SET doc_page_id = $2 WHERE id = $1`, [id, docPageId]);
  } catch (e) {
    console.error("[meeting] 회의록 문서를 만들지 못했습니다", id, e instanceof Error ? e.message : e);
  }
  return { docPageId };
}

async function lastSeen(id: number): Promise<string> {
  const r = await queryOne<{ t: string }>(
    `SELECT GREATEST(m.started_at, COALESCE(max(x.last_seen_at), m.started_at))::text AS t
       FROM meeting m LEFT JOIN meeting_attendee x ON x.meeting_id = m.id WHERE m.id = $1 GROUP BY m.id`, [id]);
  return r?.t ?? new Date().toISOString();
}

/** 몇 시간 아무도 없는 열린 회의를 끝낸다. 끝낸 수를 돌려준다(여러 번 불러도 같은 회의는 한 번만) */
async function endStaleMeetings(): Promise<number> {
  const stale = await query<{ id: number }>(
    `SELECT m.id FROM meeting m
      WHERE m.status = 'live' AND m.is_active AND m.started_at < now() - interval '${STALE_HOURS} hours'
        AND NOT EXISTS (SELECT 1 FROM meeting_attendee x WHERE x.meeting_id = m.id
                          AND x.last_seen_at > now() - interval '${STALE_HOURS} hours')
      ORDER BY m.id LIMIT 20`);
  let n = 0;
  for (const s of stale) {
    try { await finishMeeting(s.id, 0, true); n++; } catch (e) { console.error("[meeting] 자동 끝내기 실패", s.id, e instanceof Error ? e.message : e); }
  }
  return n;
}

/**
 * 아침 작업(09:00 KST, 하루 한 번) — 「끝내기」를 잊어 몇 시간째 아무도 없는 열린 회의를 끝낸다.
 * 회의록을 굳히고, 참석자 업무기록 한 줄 · 문서 › 회의록 페이지를 만든다(사람이 끝낼 때와 같다).
 * 여러 번 돌려도 같다(이미 끝난 회의는 건드리지 않는다).
 */
export async function runDailyMeetingCleanup(): Promise<{ ended: number }> {
  return { ended: await endStaleMeetings() };
}

export interface FoundDecision {
  itemId: number; body: string; votes: number; decidedAt: string;
  meetingId: number; meetingTitle: string; meetingAt: string; by: string;
}

/**
 * 결정 찾기 — 확정한 결정만, 최근 것부터. 「그때 뭐라고 정했지?」에 답하는 자리다.
 * 열린 회의의 결정도 확정했으면 나온다(회의가 안 끝나도 정한 것은 정한 것).
 * 낱말은 띄어쓰기로 나눠 **전부** 들어간 것만(결정 본문 · 회의 이름에서).
 */
export async function findDecisions(rawQ: unknown, limit = 50): Promise<FoundDecision[]> {
  const words = String(rawQ ?? "").trim().split(/\s+/).filter(Boolean).slice(0, 5).map((w) => w.slice(0, 40));
  const params: unknown[] = [];
  const conds = words.map((w) => {
    params.push(`%${w.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
    return `(i.body ILIKE $${params.length} OR m.title ILIKE $${params.length})`;
  });
  params.push(Math.min(Math.max(limit, 1), 100));
  const rows = await query<{
    id: number; body: string; votes: number; decided_at: string;
    meeting_id: number; title: string; started_at: string; who: string;
  }>(
    `SELECT i.id, i.body, coalesce(jsonb_array_length(i.meta->'votes'), 0) AS votes, i.meta->>'decidedAt' AS decided_at,
            m.id AS meeting_id, m.title, m.started_at::text, a.display_name AS who
       FROM meeting_item i JOIN meeting m ON m.id = i.meeting_id JOIN actor a ON a.id = i.created_by
      WHERE i.is_active AND m.is_active AND i.kind = 'decision' AND i.meta ? 'decidedAt'
        ${conds.length ? `AND ${conds.join(" AND ")}` : ""}
      ORDER BY i.meta->>'decidedAt' DESC
      LIMIT $${params.length}`,
    params
  );
  return rows.map((r) => ({
    itemId: r.id, body: r.body, votes: Number(r.votes), decidedAt: r.decided_at,
    meetingId: r.meeting_id, meetingTitle: r.title, meetingAt: r.started_at, by: r.who,
  }));
}

// ── 채팅 · 파일 · 리액션 (0044 · 2026-10 리디자인) ──────────────────
//
// 채팅 한 줄과 올린 파일도 `meeting_item` 에 쌓는다(kind 'chat' · 'file').
// 파일 본문은 Private Blob(`meetings/{회의}/…`)에 두고, 읽기는 회의 항목에 실제로 붙은 경로만 연다.
export const REACTIONS = ["👍", "👏", "🙌", "❓"] as const;
/** 함수 본문으로 바로 받는 길(저장소 없는 로컬 · 예전 화면) — 운영 함수 본문 한도(4.5MB) 안 */
export const MEETING_FILE_MAX = 4 * 1024 * 1024;
/** 브라우저가 저장소로 바로 올리는 길 — 영상 · 큰 PDF 도 */
export const MEETING_UPLOAD_MAX = 50 * 1024 * 1024;
/** 회의 자료로 받는 형식 — 업무기록 첨부(이미지 · PDF · 오피스 · 한글 · zip · txt) + 영상 */
export const MEETING_TYPES: Record<string, string> = {
  ...WORKLOG_TYPES, "video/mp4": "mp4", "video/webm": "webm", "video/quicktime": "mov",
};
const FILE_PATH_RE = /^meetings\/(\d+)\/[0-9a-f-]{36}-[^/]+$/i;
/** 경로 `meetings/<회의>/<uuid>-<이름>` 의 회의 번호 — 규칙 밖이면 null */
export const meetingIdOfPath = (p: string): number | null => { const m = FILE_PATH_RE.exec(p); return m ? Number(m[1]) : null; };
export const newMeetingPath = (id: number, name: string) => `meetings/${id}/${randomUUID()}-${safeName(name)}`;

async function insertItem(id: number, actorId: number, kind: "chat" | "file", body: string, url: string | null, meta: Record<string, unknown>) {
  const row = await queryOne<{ id: number }>(
    `INSERT INTO meeting_item (meeting_id, kind, body, url, meta, created_by, position)
     VALUES ($1, $2, $3, $4, $5::jsonb, $6,
             (SELECT coalesce(max(position), 0) + 1 FROM meeting_item WHERE meeting_id = $1 AND kind = $2))
     RETURNING id`,
    [id, kind, body, url, JSON.stringify(meta), actorId]
  );
  await heartbeat(id, actorId);
  return row!.id;
}

export async function addChat(id: number, actorId: number, raw: unknown): Promise<number> {
  await liveOrThrow(id);
  const body = String(raw ?? "").trim().slice(0, 1000);
  if (!body) throw new MeetingError("내용이 비었습니다.");
  return insertItem(id, actorId, "chat", body, null, {});
}

export async function addFile(id: number, actorId: number, f: { pathname: string; name: string; size: number; mime: string }): Promise<number> {
  await liveOrThrow(id);
  return insertItem(id, actorId, "file", f.name.slice(0, 200) || "파일", f.pathname,
    { name: f.name.slice(0, 200), size: f.size, mime: f.mime });
}

/** 리액션 — 같은 사람이 다시 누르면 거둔다 */
export async function toggleReaction(id: number, itemId: number, actorId: number, emoji: unknown): Promise<void> {
  await liveOrThrow(id);
  const e = String(emoji ?? "");
  if (!(REACTIONS as readonly string[]).includes(e)) throw new MeetingError("리액션이 올바르지 않습니다.");
  const it = await queryOne<{ meta: Record<string, unknown> }>(
    `SELECT meta FROM meeting_item WHERE id = $1 AND meeting_id = $2 AND is_active AND kind IN ('chat', 'file')`, [itemId, id]);
  if (!it) throw new MeetingError("메시지를 찾을 수 없습니다.", 404);
  const meta = { ...(it.meta ?? {}) };
  const reactions = { ...((meta.reactions ?? {}) as Record<string, number[]>) };
  const set = new Set(Array.isArray(reactions[e]) ? reactions[e] : []);
  if (set.has(actorId)) set.delete(actorId); else set.add(actorId);
  if (set.size) reactions[e] = Array.from(set); else delete reactions[e];
  meta.reactions = reactions;
  await query(`UPDATE meeting_item SET meta = $2::jsonb, updated_at = now() WHERE id = $1`, [itemId, JSON.stringify(meta)]);
  await heartbeat(id, actorId);
}

/**
 * 모두에게 띄우기(0049) — 그 회의의 살아 있는 파일 · 링크 하나를 함께 본다. null 이면 거둔다.
 * 누구나 띄운다(회의에서 자료를 보여 주는 건 발표하는 사람이다). 거두는 것도 누구나 — 자리가 하나라 막지 않는다.
 */
export async function setPresent(id: number, actorId: number, rawItemId: unknown): Promise<void> {
  await liveOrThrow(id);
  let itemId: number | null = null;
  if (rawItemId !== null && rawItemId !== undefined) {
    itemId = Number(rawItemId);
    const it = await queryOne<{ id: number }>(
      `SELECT id FROM meeting_item WHERE id = $1 AND meeting_id = $2 AND is_active AND kind IN ('file', 'link')`, [itemId, id]);
    if (!it) throw new MeetingError("띄울 자료를 찾을 수 없습니다.", 404);
  }
  await query(`UPDATE meeting SET present_item_id = $2, present_by = $3, present_at = now() WHERE id = $1`,
    [id, itemId, itemId ? actorId : null]);
  await heartbeat(id, actorId);
}

/** 회의 파일 읽기 — 그 회의에 실제로 올라간 경로만 */
export async function meetingFileOf(id: number, itemId: number): Promise<{ pathname: string; name: string } | null> {
  const r = await queryOne<{ url: string; body: string }>(
    `SELECT url, body FROM meeting_item WHERE id = $1 AND meeting_id = $2 AND kind = 'file' AND is_active`, [itemId, id]);
  return r && r.url ? { pathname: r.url, name: r.body } : null;
}

// ── 0045 회의록 본문 · 내 메모 ──────────────────────────────────────
//
// 회의록은 끝난 뒤에도 고친다(회의 중엔 받아 적고, 끝나고 다듬는다). 굳은 `minutes`(안건 · 결정 ·
// 할 일 · 링크)와는 따로다. 동시에 고치면 rev 가 다른 쪽이 409 를 받고 최신 판을 받아 간다.
export const NOTES_MAX = 100_000;

export class NotesConflict extends Error {
  constructor(public current: MeetingNotes) { super("다른 사람이 먼저 고쳤습니다. 최신 회의록을 불러왔습니다."); }
}

async function readNotes(id: number): Promise<MeetingNotes | null> {
  const r = await queryOne<{ notes: string; notes_rev: number; who: string | null; notes_at: string | null }>(
    `SELECT m.notes, m.notes_rev, a.display_name AS who, m.notes_at::text FROM meeting m LEFT JOIN actor a ON a.id = m.notes_by WHERE m.id = $1`, [id]);
  return r ? { body: r.notes, rev: r.notes_rev, by: r.who, at: r.notes_at } : null;
}

export async function saveNotes(id: number, actorId: number, rawBody: unknown, rawRev: unknown): Promise<MeetingNotes> {
  const body = String(rawBody ?? "").slice(0, NOTES_MAX);
  const rev = Number(rawRev);
  if (!Number.isInteger(rev) || rev < 0) throw new MeetingError("판 번호가 없습니다.");
  // 끝나서 「문서 › 회의록」이 생긴 회의는 문서 한 곳에서 고친다 — 두 곳을 고치면 찾기 · 내용이 어긋난다(2026-12 3차)
  const lock = await queryOne<{ id: number }>(`SELECT id FROM meeting WHERE id = $1 AND status = 'ended' AND doc_page_id IS NOT NULL`, [id]);
  if (lock) throw new MeetingError("끝난 회의의 회의록은 문서에서 고칩니다.", 409);
  const done = await queryOne<{ id: number }>(
    `UPDATE meeting SET notes = $2, notes_rev = notes_rev + 1, notes_by = $3, notes_at = now()
      WHERE id = $1 AND notes_rev = $4 RETURNING id`, [id, body, actorId, rev]);
  const cur = await readNotes(id);
  if (!cur) throw new MeetingError("회의를 찾을 수 없습니다.", 404);
  if (!done) throw new NotesConflict(cur);
  return cur;
}

export async function getMemo(id: number, actorId: number): Promise<{ body: string; at: string | null }> {
  const r = await queryOne<{ body: string; updated_at: string }>(
    `SELECT body, updated_at::text FROM meeting_memo WHERE meeting_id = $1 AND actor_id = $2`, [id, actorId]);
  return { body: r?.body ?? "", at: r?.updated_at ?? null };
}

export async function saveMemo(id: number, actorId: number, rawBody: unknown): Promise<{ at: string }> {
  const exists = await queryOne<{ id: number }>(`SELECT id FROM meeting WHERE id = $1 AND is_active`, [id]);
  if (!exists) throw new MeetingError("회의를 찾을 수 없습니다.", 404);
  const r = await queryOne<{ updated_at: string }>(
    `INSERT INTO meeting_memo (meeting_id, actor_id, body) VALUES ($1, $2, $3)
     ON CONFLICT (meeting_id, actor_id) DO UPDATE SET body = EXCLUDED.body, updated_at = now()
     RETURNING updated_at::text`, [id, actorId, String(rawBody ?? "").slice(0, NOTES_MAX)]);
  return { at: r!.updated_at };
}
