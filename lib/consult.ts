// 고객상담 (0052) — 서버 규칙 한 곳.
//   보기 · 쓰기: 팀원 이상(뷰어는 못 본다 — 연락처가 개인정보다)
//   지우기: 등록한 사람 또는 팀장. 지우기는 is_active = false(소프트)
//   Claude 를 거친 세션: 등록 · 연락 기록 · 읽기만. 고치기 · 지우기는 사람이 화면에서
import { query, queryOne } from "@/lib/db";
import { isLeadUser } from "@/lib/task-permission";
import { viaClaude } from "@/lib/claude-guard";
import type { SessionUser } from "@/lib/types";
import { isConsultStatus, tidyContact } from "@/lib/consult-words";

export class ConsultError extends Error { constructor(msg: string, public status = 400) { super(msg); } }

export function mustSee(s: SessionUser) {
  if (s.role === "viewer") throw new ConsultError("고객상담은 팀원부터 볼 수 있습니다.", 403);
}

export interface Consult {
  id: number; receivedOn: string; kind: string; customer: string; contact: string; channel: string; body: string; request: string;
  status: string; ownerId: number | null; ownerName: string | null; nextOn: string | null;
  createdById: number | null; createdByName: string | null; createdAt: string; updatedAt: string; notes: number;
}
export interface ConsultNote { id: number; authorName: string; body: string; at: string }

const SELECT = `SELECT c.id, c.received_on::text, c.kind, c.customer, c.contact, c.channel, c.body, c.request, c.status,
                       c.owner_id, o.display_name AS owner_name, c.next_on::text, c.created_by, b.display_name AS created_by_name,
                       c.created_at::text, c.updated_at::text,
                       (SELECT count(*)::int FROM consult_note n WHERE n.consult_id = c.id) AS notes
                  FROM consult c LEFT JOIN actor o ON o.id = c.owner_id LEFT JOIN actor b ON b.id = c.created_by`;
interface Row {
  id: number; received_on: string; kind: string; customer: string; contact: string; channel: string; body: string; request: string;
  status: string; owner_id: number | null; owner_name: string | null; next_on: string | null; created_by: number | null;
  created_by_name: string | null; created_at: string; updated_at: string; notes: number;
}
const out = (r: Row): Consult => ({
  id: r.id, receivedOn: r.received_on, kind: r.kind, customer: r.customer, contact: r.contact, channel: r.channel, body: r.body,
  request: r.request, status: r.status, ownerId: r.owner_id, ownerName: r.owner_name, nextOn: r.next_on,
  createdById: r.created_by, createdByName: r.created_by_name, createdAt: r.created_at, updatedAt: r.updated_at, notes: r.notes,
});

export async function listConsults(): Promise<Consult[]> {
  return (await query<Row>(`${SELECT} WHERE c.is_active ORDER BY c.received_on DESC, c.id DESC LIMIT 1000`)).map(out);
}
export async function getConsult(id: number): Promise<{ consult: Consult; notes: ConsultNote[] } | null> {
  const r = await queryOne<Row>(`${SELECT} WHERE c.id = $1 AND c.is_active`, [id]);
  if (!r) return null;
  const notes = await query<{ id: number; author_name: string; body: string; created_at: string }>(
    `SELECT n.id, a.display_name AS author_name, n.body, n.created_at::text FROM consult_note n JOIN actor a ON a.id = n.author_id
      WHERE n.consult_id = $1 ORDER BY n.created_at DESC, n.id DESC`, [id]);
  return { consult: out(r), notes: notes.map((n) => ({ id: n.id, authorName: n.author_name, body: n.body, at: n.created_at })) };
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
  return row!.id;
}

/** 고치기 — 보낸 칸만. 상태 · 담당 · 다음 연락일 · 내용 칸 모두 */
export async function updateConsult(s: SessionUser, id: number, p: Record<string, unknown>): Promise<void> {
  mustSee(s);
  if (viaClaude(s)) throw new ConsultError("Claude 로는 상담을 등록하고 연락 기록만 남길 수 있습니다. 고치기는 앱 화면에서 하세요.", 403);
  const cur = await queryOne<{ id: number }>(`SELECT id FROM consult WHERE id = $1 AND is_active`, [id]);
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
  if ("ownerId" in p) set("owner_id", await ownerOk(p.ownerId));
  if (!sets.length) return;
  try {
    await query(`UPDATE consult SET ${sets.join(", ")}, updated_at = now() WHERE id = $1`, vals);
  } catch (e) {
    if (String(e).includes("consult_has_body")) throw new ConsultError("상담 내용이나 요청 사항 중 하나는 남겨 주세요.");
    throw e;
  }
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

/** 연락 기록 한 줄 — 접수 상태면 진행으로 넘긴다 */
export async function addConsultNote(s: SessionUser, id: number, bodyIn: unknown): Promise<void> {
  mustSee(s);
  const body = text(bodyIn, 2000);
  if (!body) throw new ConsultError("기록할 내용을 적어 주세요.");
  const c = await queryOne<{ id: number }>(`SELECT id FROM consult WHERE id = $1 AND is_active`, [id]);
  if (!c) throw new ConsultError("상담을 찾지 못했습니다.", 404);
  await query(`INSERT INTO consult_note (consult_id, author_id, body) VALUES ($1, $2, $3)`, [id, s.id, body]);
  await query(`UPDATE consult SET updated_at = now(), status = CASE WHEN status = 'new' THEN 'doing' ELSE status END WHERE id = $1`, [id]);
}
