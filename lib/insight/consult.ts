// 고객상담 (0052) — 서버 규칙 한 곳.
//   보기 · 쓰기: 팀원 이상(뷰어는 못 본다 — 연락처가 개인정보다)
//   지우기: 등록한 사람 또는 팀장. 지우기는 is_active = false(소프트)
//   Claude 를 거친 세션: 등록 · 연락 기록 · 읽기만. 고치기 · 지우기는 사람이 화면에서
//   알림(2026-12 점검): 담당이 정해지면 그 사람에게 · 다음 연락일 아침에 담당에게(runDailyConsultReminders).
//     알림 글에는 「구분 · 고객 이름/기관」(목록에 보이는 것)만 — 연락처 · 상담 내용은 넣지 않는다
//   업무로 등록: 한 상담에 업무 하나(task_id). 있으면 다시 만들지 않는다
import { query, queryOne } from "../core/db";
import { isLeadUser } from "../work/task-permission";
import { viaClaude } from "../ai/claude-guard";
import type { SessionUser } from "../core/types";
import { isConsultStatus, tidyContact } from "./consult-words";
import { createNotification } from "../activity/inbox";
import { notify as pushNotify } from "../activity/push";
import { kstToday } from "../core/time";

export class ConsultError extends Error { constructor(msg: string, public status = 400) { super(msg); } }

export function mustSee(s: SessionUser) {
  if (s.role === "viewer") throw new ConsultError("고객상담은 팀원부터 볼 수 있습니다.", 403);
}

export interface Consult {
  id: number; receivedOn: string; kind: string; customer: string; contact: string; channel: string; body: string; request: string;
  status: string; ownerId: number | null; ownerName: string | null; nextOn: string | null;
  createdById: number | null; createdByName: string | null; createdAt: string; updatedAt: string; notes: number;
  taskId: number | null;
}
export interface ConsultNote { id: number; authorName: string; body: string; at: string }

const SELECT = `SELECT c.id, c.received_on::text, c.kind, c.customer, c.contact, c.channel, c.body, c.request, c.status,
                       c.owner_id, o.display_name AS owner_name, c.next_on::text, c.created_by, b.display_name AS created_by_name,
                       c.created_at::text, c.updated_at::text, c.task_id,
                       (SELECT count(*)::int FROM consult_note n WHERE n.consult_id = c.id) AS notes
                  FROM consult c LEFT JOIN actor o ON o.id = c.owner_id LEFT JOIN actor b ON b.id = c.created_by`;
interface Row {
  id: number; received_on: string; kind: string; customer: string; contact: string; channel: string; body: string; request: string;
  status: string; owner_id: number | null; owner_name: string | null; next_on: string | null; created_by: number | null;
  created_by_name: string | null; created_at: string; updated_at: string; notes: number; task_id: number | null;
}
const out = (r: Row): Consult => ({
  id: r.id, receivedOn: r.received_on, kind: r.kind, customer: r.customer, contact: r.contact, channel: r.channel, body: r.body,
  request: r.request, status: r.status, ownerId: r.owner_id, ownerName: r.owner_name, nextOn: r.next_on,
  createdById: r.created_by, createdByName: r.created_by_name, createdAt: r.created_at, updatedAt: r.updated_at, notes: r.notes,
  taskId: r.task_id,
});
/** 알림에 쓰는 이름 — 목록에 보이는 「구분 고객」만(연락처 · 내용은 넣지 않는다) */
const label = (kind: string, customer: string) => [kind, customer].filter(Boolean).join(" ").slice(0, 60) || "고객";

/** 담당이 된 사람에게 — 앱 알림 + 기기 알림. 스스로 맡으면 안 보낸다 */
async function tellOwner(id: number, ownerId: number | null, actor: SessionUser): Promise<void> {
  if (!ownerId || ownerId === actor.id) return;
  const c = await queryOne<{ kind: string; customer: string }>(`SELECT kind, customer FROM consult WHERE id = $1`, [id]);
  if (!c) return;
  const who = label(c.kind, c.customer);
  await createNotification({ userId: ownerId, type: "assign", refType: "consult", refId: id, actorId: actor.id,
    snippet: `고객상담 담당 · ${who}` }).catch(() => "skipped");
  await pushNotify([ownerId], "assign", { title: "고객상담을 맡았습니다", body: `${who} · ${actor.name.replace(/ \(Claude\)$/, "")} 님이 정했습니다`,
    url: `/v3/consult?c=${id}`, tag: `consult-${id}` }).catch(() => 0);
}

export async function listConsults(): Promise<Consult[]> {
  return (await query<Row>(`${SELECT} WHERE c.is_active ORDER BY c.received_on DESC, c.id DESC LIMIT 1000`)).map(out);
}
export async function getConsult(id: number): Promise<{ consult: Consult; notes: ConsultNote[] } | null> {
  const r = await queryOne<Row>(`${SELECT} WHERE c.id = $1 AND c.is_active`, [id]);
  if (!r) return null;
  const notes = await query<{ id: number; author_name: string; body: string; created_at: string; minutes: number | null }>(
    `SELECT n.id, a.display_name AS author_name, n.body, n.created_at::text, n.minutes FROM consult_note n JOIN actor a ON a.id = n.author_id
      WHERE n.consult_id = $1 ORDER BY n.created_at DESC, n.id DESC`, [id]);
  return { consult: out(r), notes: notes.map((n) => ({ id: n.id, authorName: n.author_name, body: n.body, at: n.created_at, minutes: n.minutes })) };
}

const text = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);
const isDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
async function ownerOk(v: unknown): Promise<number | null> {
  if (v === null || v === "" || v === undefined) return null;
  const id = Number(v);
  const ok = Number.isInteger(id) && id > 0 && await queryOne(`SELECT id FROM actor WHERE id = $1 AND type = 'human' AND is_active`, [id]);
  if (!ok) throw new ConsultError("담당자를 찾지 못했습니다.", 404);
  return id;
}

export async function createConsult(s: SessionUser, p: Record<string, unknown>): Promise<number> {
  mustSee(s);
  const body = text(p.body, 4000), request = text(p.request, 2000);
  if (!body && !request) throw new ConsultError("상담 내용이나 요청 사항을 적어 주세요.");
  const row = await queryOne<{ id: number }>(
    `INSERT INTO consult (received_on, kind, customer, contact, channel, body, request, status, owner_id, next_on, created_by)
     VALUES (COALESCE($1::date, (now() AT TIME ZONE 'Asia/Seoul')::date), $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id`,
    [isDate(p.receivedOn) ? p.receivedOn : null, text(p.kind, 30), text(p.customer, 100), tidyContact(text(p.contact, 100)),
     text(p.channel, 30), body, request, isConsultStatus(p.status) ? p.status : "new", await ownerOk(p.ownerId),
     isDate(p.nextOn) ? p.nextOn : null, s.id]);
  const owner = await queryOne<{ owner_id: number | null }>(`SELECT owner_id FROM consult WHERE id = $1`, [row!.id]);
  await tellOwner(row!.id, owner?.owner_id ?? null, s);
  return row!.id;
}

/** 고치기 — 보낸 칸만. 상태 · 담당 · 다음 연락일 · 내용 칸 모두 */
export async function updateConsult(s: SessionUser, id: number, p: Record<string, unknown>): Promise<void> {
  mustSee(s);
  if (viaClaude(s)) throw new ConsultError("Claude 로는 상담을 등록하고 연락 기록만 남길 수 있습니다. 고치기는 앱 화면에서 하세요.", 403);
  const cur = await queryOne<{ id: number; owner_id: number | null }>(`SELECT id, owner_id FROM consult WHERE id = $1 AND is_active`, [id]);
  if (!cur) throw new ConsultError("상담을 찾지 못했습니다.", 404);
  const sets: string[] = [], vals: unknown[] = [id];
  const set = (col: string, v: unknown) => { vals.push(v); sets.push(`${col} = $${vals.length}`); };
  for (const [k, col, max] of [["kind", "kind", 30], ["customer", "customer", 100], ["channel", "channel", 30], ["body", "body", 4000], ["request", "request", 2000]] as const) {
    if (k in p) set(col, text(p[k], max));
  }
  if ("contact" in p) set("contact", tidyContact(text(p.contact, 100)));
  if ("status" in p) { if (!isConsultStatus(p.status)) throw new ConsultError("상태를 골라 주세요."); set("status", p.status); }
  if ("receivedOn" in p) { if (!isDate(p.receivedOn)) throw new ConsultError("접수일을 골라 주세요."); set("received_on", p.receivedOn); }
  if ("nextOn" in p) set("next_on", isDate(p.nextOn) ? p.nextOn : null);
  let newOwner: number | null | undefined;
  if ("ownerId" in p) { newOwner = await ownerOk(p.ownerId); set("owner_id", newOwner); }
  // 다음 연락일을 바꾸면 그날 아침 알림을 다시 보낼 수 있게
  if ("nextOn" in p) sets.push("reminded_on = NULL");
  if (!sets.length) return;
  try {
    await query(`UPDATE consult SET ${sets.join(", ")}, updated_at = now() WHERE id = $1`, vals);
  } catch (e) {
    if (String(e).includes("consult_has_body")) throw new ConsultError("상담 내용이나 요청 사항 중 하나는 남겨 주세요.");
    throw e;
  }
  if (newOwner !== undefined && newOwner !== cur.owner_id) await tellOwner(id, newOwner, s);
}

/**
 * 「업무로 등록」으로 만든 업무를 상담에 붙인다 — 한 번만. 이미 붙어 있으면 409 와 그 업무 번호.
 * (업무 자체는 화면이 업무 API 로 만든다 — 담당 · 공개 규칙은 업무 API 가 지킨다)
 */
export class ConsultTaskTaken extends ConsultError { constructor(public taskId: number) { super(`이미 업무 #${taskId} 로 등록한 상담입니다.`, 409); } }
export async function linkConsultTask(s: SessionUser, id: number, rawTaskId: unknown): Promise<void> {
  mustSee(s);
  if (viaClaude(s)) throw new ConsultError("Claude 로는 상담을 고칠 수 없습니다. 앱 화면에서 하세요.", 403);
  const taskId = Number(rawTaskId);
  if (!Number.isInteger(taskId) || taskId <= 0) throw new ConsultError("업무 번호가 올바르지 않습니다.");
  const t = await queryOne<{ id: number }>(`SELECT id FROM task WHERE id = $1`, [taskId]);
  if (!t) throw new ConsultError("업무를 찾지 못했습니다.", 404);
  const done = await queryOne<{ id: number }>(
    `UPDATE consult SET task_id = $2, updated_at = now() WHERE id = $1 AND is_active AND task_id IS NULL RETURNING id`, [id, taskId]);
  if (done) return;
  const cur = await queryOne<{ task_id: number | null }>(`SELECT task_id FROM consult WHERE id = $1 AND is_active`, [id]);
  if (!cur) throw new ConsultError("상담을 찾지 못했습니다.", 404);
  throw new ConsultTaskTaken(cur.task_id ?? 0);
}

/** 지우기(소프트) — 등록한 사람 또는 팀장 */
export async function removeConsult(s: SessionUser, id: number): Promise<void> {
  mustSee(s);
  if (viaClaude(s)) throw new ConsultError("Claude 로는 상담을 지울 수 없습니다. 앱 화면에서 하세요.", 403);
  const c = await queryOne<{ created_by: number | null }>(`SELECT created_by FROM consult WHERE id = $1 AND is_active`, [id]);
  if (!c) throw new ConsultError("상담을 찾지 못했습니다.", 404);
  if (c.created_by !== s.id && !isLeadUser(s)) throw new ConsultError("등록한 사람이나 팀장만 지울 수 있습니다.", 403);
  await query(`UPDATE consult SET is_active = false, updated_at = now() WHERE id = $1`, [id]);
}

/** 응대에 쓴 분 — 비우면 null, 0~600 분만 */
export function supportMinutes(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const m = Number(v);
  if (!Number.isInteger(m) || m < 0 || m > 600) throw new ConsultError("응대 시간은 0~600분으로 적어 주세요.");
  return m;
}

/** 연락 기록 한 줄 — 접수 상태면 진행으로 넘긴다 */
export async function addConsultNote(s: SessionUser, id: number, bodyIn: unknown, minutesIn?: unknown): Promise<void> {
  mustSee(s);
  const body = text(bodyIn, 2000);
  const minutes = supportMinutes(minutesIn);
  if (!body) throw new ConsultError("기록할 내용을 적어 주세요.");
  const c = await queryOne<{ id: number }>(`SELECT id FROM consult WHERE id = $1 AND is_active`, [id]);
  if (!c) throw new ConsultError("상담을 찾지 못했습니다.", 404);
  await query(`INSERT INTO consult_note (consult_id, author_id, body, minutes) VALUES ($1, $2, $3, $4)`, [id, s.id, body, minutes]);
  await query(`UPDATE consult SET updated_at = now(), status = CASE WHEN status = 'new' THEN 'doing' ELSE status END WHERE id = $1`, [id]);
}

/**
 * 홈 달력에 「연락: ○○」 — 기간 안의 다음 연락일(끝난 상담 빼고). 연락처 · 내용 없이 이름 · 담당만.
 */
export async function consultsForCalendar(s: SessionUser, from: string, to: string): Promise<{ id: number; nextOn: string; label: string; ownerId: number | null; ownerName: string | null }[]> {
  mustSee(s);
  const rows = await query<{ id: number; next_on: string; kind: string; customer: string; owner_id: number | null; owner_name: string | null }>(
    `SELECT c.id, c.next_on::text, c.kind, c.customer, c.owner_id, o.display_name AS owner_name
       FROM consult c LEFT JOIN actor o ON o.id = c.owner_id
      WHERE c.is_active AND c.status <> 'done' AND c.next_on BETWEEN $1::date AND $2::date
      ORDER BY c.next_on, c.id LIMIT 300`, [from, to]);
  return rows.map((r) => ({ id: r.id, nextOn: r.next_on, label: label(r.kind, r.customer), ownerId: r.owner_id, ownerName: r.owner_name }));
}

/**
 * 아침 작업(09:00 KST, 하루 한 번) — 다음 연락일이 오늘인 상담을 담당자에게 알린다(앱 알림 + 기기 알림).
 * 사람마다 한 통으로 묶는다. 같은 날 다시 돌려도 보낸 상담은 건너뛴다(reminded_on).
 * 끝난 상담 · 담당 없는 상담 · 뷰어 담당(상담을 못 본다)은 빼고, 알림 글에는 고객 구분 · 이름만 넣는다.
 */
export async function runDailyConsultReminders(): Promise<{ consults: number; people: number }> {
  const today = kstToday();
  const rows = await query<{ id: number; owner_id: number; kind: string; customer: string }>(
    `UPDATE consult c SET reminded_on = $1::date
      WHERE c.is_active AND c.status <> 'done' AND c.next_on = $1::date AND c.owner_id IS NOT NULL
        AND c.reminded_on IS DISTINCT FROM $1::date
        AND EXISTS (SELECT 1 FROM actor a WHERE a.id = c.owner_id AND a.is_active)
        AND NOT EXISTS (SELECT 1 FROM account x WHERE x.actor_id = c.owner_id AND x.role = 'viewer')
      RETURNING c.id, c.owner_id, c.kind, c.customer`, [today]);
  const byOwner = new Map<number, typeof rows>();
  for (const r of rows) byOwner.set(r.owner_id, [...(byOwner.get(r.owner_id) ?? []), r]);
  for (const [owner, xs] of Array.from(byOwner.entries())) {
    for (const r of xs) {
      await createNotification({ userId: owner, type: "deadline", refType: "consult", refId: r.id, actorId: null,
        snippet: `오늘 연락할 상담 · ${label(r.kind, r.customer)}`, dedupeKey: `consult-next-${r.id}-${today}` }).catch(() => "skipped");
    }
    const first = label(xs[0].kind, xs[0].customer);
    await pushNotify([owner], "due", {
      title: `오늘 연락할 상담 ${xs.length}건`, body: xs.length > 1 ? `${first} 외 ${xs.length - 1}건` : first,
      url: xs.length > 1 ? "/v3/consult?mine=1" : `/v3/consult?c=${xs[0].id}`, tag: `consult-next-${today}`,
    }, 8000).catch(() => 0);
  }
  return { consults: rows.length, people: byOwner.size };
}
