// 일정 시각 · 참석자 규칙 (2026-12 점검 — 「회의 예약」 · 시간 있는 일정).
//
// 일정은 원래 날짜만(종일)이었다. 이제 시작 시각을 넣을 수 있다:
//   종일      start_at = 시작일 00:00 KST, end_at = 종료일 다음 날 00:00 KST(끝 미포함)
//   시각 있음 start_at = 시작일 HH:MM KST, end_at = 종료일 끝 시각(없으면 시작 + 1시간)
// 날짜만 고쳐도 시각은 그대로 둔다(예전엔 날짜를 고치면 종일로 바뀌었다).
import { query } from "../core/db";
import { addDays, diffDays } from "../core/rules";

const TZ = "+09:00";
export const MAX_SPAN = 60; // 일 — 실수로 몇 달짜리 막대가 깔리지 않게
export const isDate = (v: unknown): v is string =>
  typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && addDays(v, 0) === v; // 2월 30일 같은 날을 거른다
export const isTime = (v: unknown): v is string => typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);

/** 제목 · 날짜 확인 — 틀리면 문구, 맞으면 null */
export function checkEvent(title: string, start: unknown, end: unknown): string | null {
  if (!title) return "일정 제목을 입력하세요.";
  if (title.length > 120) return "제목은 120자까지입니다.";
  if (!isDate(start) || !isDate(end)) return "시작일 · 종료일(YYYY-MM-DD)이 필요합니다.";
  if (end < start) return "종료일이 시작일보다 앞설 수 없습니다.";
  if (diffDays(end, start) + 1 > MAX_SPAN) return `일정은 ${MAX_SPAN}일까지 잡을 수 있습니다.`;
  return null;
}

/** 저장값 [start_at, end_at] — 시각이 없으면 종일. 틀리면 문구를 던진다 */
export function toRange(start: string, end: string, startTime: string | null, endTime: string | null): [string, string] {
  if (!startTime) return [`${start}T00:00:00${TZ}`, `${addDays(end, 1)}T00:00:00${TZ}`];
  const s = `${start}T${startTime}:00${TZ}`;
  const e = endTime ? `${end}T${endTime}:00${TZ}` : new Date(Date.parse(s) + 3600e3).toISOString();
  if (Date.parse(e) <= Date.parse(s)) throw new EventInputError("끝나는 시각이 시작 시각보다 늦어야 합니다.");
  return [s, e];
}

export class EventInputError extends Error {}

/** 참석자 — 활성 사람만, 최대 40명 */
export async function cleanParticipants(raw: unknown): Promise<number[]> {
  if (!Array.isArray(raw)) return [];
  const ids = Array.from(new Set(raw.map(Number).filter((n) => Number.isInteger(n) && n > 0))).slice(0, 40);
  if (!ids.length) return [];
  const ok = await query<{ id: number }>(`SELECT id FROM actor WHERE id = ANY($1) AND type = 'human' AND is_active`, [ids]);
  return ok.map((r) => r.id);
}
/** 참석자 맞추기 — 빠진 사람은 is_active = false(줄은 남긴다), 다시 들어오면 살린다 */
export async function setParticipants(eventId: number, ids: number[]): Promise<void> {
  await query(`UPDATE event_participant SET is_active = false WHERE event_id = $1 AND NOT (actor_id = ANY($2))`, [eventId, ids]);
  for (const a of ids) {
    await query(`INSERT INTO event_participant (event_id, actor_id) VALUES ($1, $2)
                 ON CONFLICT (event_id, actor_id) DO UPDATE SET is_active = true`, [eventId, a]);
  }
}

/** 회의 예약의 안건 — 한 줄에 하나, 20줄 · 줄마다 200자까지. 비면 null (2026-12 3차) */
export function cleanAgenda(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const lines = v.split(/\r?\n/).map((l) => l.replace(/^\s*(?:[-*•·]|\d+[.)])\s*/, "").trim().slice(0, 200)).filter(Boolean).slice(0, 20);
  return lines.length ? lines.join("\n") : null;
}
