// 일정 수정 · 삭제 — 만든 사람이나 팀장만.
// 날짜 · 시각 규칙은 lib/home/event-time.ts 머리말과 같다. 날짜만 고쳐도 시각은 그대로 둔다(2026-12 점검 —
// 예전에는 날짜를 고치면 종일 일정으로 바뀌었다). 시각을 지우려면 startTime: null.
import { NextResponse } from "next/server";
import { requireSession } from "@/lib/core/auth";
import { query, queryOne } from "@/lib/core/db";
import { jsonError } from "@/lib/core/api";
import { logActivity } from "@/lib/activity";
import { hasLead } from "@/lib/core/types";
import { md } from "@/lib/core/rules";
import { checkEvent, cleanAgenda, cleanParticipants, EventInputError, isTime, setParticipants, toRange } from "@/lib/home/event-time";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NOT_FOUND = { error: "일정을 찾을 수 없습니다." };
const spanLabel = (start: string, end: string) => `(${md(start)}${end !== start ? `~${md(end)}` : ""})`;

interface Row { id: number; title: string; created_by: number | null; start_date: string; end_date: string; start_time: string | null; end_time: string | null; end_date_raw: string; is_meeting: boolean }

/** 고칠 수 있는 일정인가 — 없으면 404, 권한이 없으면 403 응답을 돌려준다 */
async function load(idText: string): Promise<{ row: Row; session: Awaited<ReturnType<typeof requireSession>> } | NextResponse> {
  const session = await requireSession();
  const id = Number(idText);
  if (!Number.isInteger(id)) return NextResponse.json(NOT_FOUND, { status: 404 });
  const row = await queryOne<Row>(
    `SELECT id, title, created_by, is_meeting,
            to_char(start_at AT TIME ZONE 'Asia/Seoul', 'YYYY-MM-DD') AS start_date,
            to_char(GREATEST(start_at, end_at - interval '1 second') AT TIME ZONE 'Asia/Seoul', 'YYYY-MM-DD') AS end_date,
            to_char(end_at AT TIME ZONE 'Asia/Seoul', 'YYYY-MM-DD') AS end_date_raw,
            CASE WHEN (start_at AT TIME ZONE 'Asia/Seoul')::time = '00:00' AND (end_at AT TIME ZONE 'Asia/Seoul')::time = '00:00'
                 THEN NULL ELSE to_char(start_at AT TIME ZONE 'Asia/Seoul', 'HH24:MI') END AS start_time,
            CASE WHEN (start_at AT TIME ZONE 'Asia/Seoul')::time = '00:00' AND (end_at AT TIME ZONE 'Asia/Seoul')::time = '00:00'
                 THEN NULL ELSE to_char(end_at AT TIME ZONE 'Asia/Seoul', 'HH24:MI') END AS end_time
       FROM event WHERE id = $1 AND is_active = true`,
    [id]
  );
  if (!row) return NextResponse.json(NOT_FOUND, { status: 404 });
  if (row.created_by !== session.id && !hasLead(session.role)) {
    return NextResponse.json({ error: "만든 사람이나 팀장만 고칠 수 있습니다." }, { status: 403 });
  }
  return { row, session };
}

/** { title?, startDate?, endDate?, startTime?(HH:MM | null), endTime?, participantIds? } */
export async function PATCH(request: Request, { params }: { params: { id: string } }) {
  try {
    const got = await load(params.id);
    if (got instanceof NextResponse) return got;
    const { row, session } = got;
    const payload = await request.json().catch(() => ({}));

    const title = typeof payload.title === "string" ? payload.title.trim() : row.title;
    const datesGiven = payload.startDate !== undefined || payload.endDate !== undefined;
    const timeGiven = "startTime" in payload || "endTime" in payload;
    const start = payload.startDate ?? row.start_date;
    // 시각 있는 일정의 끝 날짜는 끝 시각이 있는 날(자정을 넘기지 않으면 시작일과 같다)
    const end = payload.endDate ?? (row.start_time ? row.end_date_raw : row.end_date);
    const bad = checkEvent(title, start, end);
    if (bad) return NextResponse.json({ error: bad }, { status: 400 });
    if (row.is_meeting && "startTime" in payload && !isTime(payload.startTime)) {
      return NextResponse.json({ error: "회의 예약은 시작 시각이 필요합니다." }, { status: 400 });
    }

    if (datesGiven || timeGiven) {
      const startTime = "startTime" in payload ? (isTime(payload.startTime) ? payload.startTime : null) : row.start_time;
      const endTime = startTime ? ("endTime" in payload ? (isTime(payload.endTime) ? payload.endTime : null) : row.end_time) : null;
      let range: [string, string];
      try { range = toRange(start, startTime ? (payload.endDate ?? start) : end, startTime, endTime); }
      catch (e) { if (e instanceof EventInputError) return NextResponse.json({ error: e.message }, { status: 400 }); throw e; }
      await query(`UPDATE event SET title = $2, start_at = $3::timestamptz, end_at = $4::timestamptz WHERE id = $1`,
        [row.id, title, range[0], range[1]]);
    } else {
      await query(`UPDATE event SET title = $2 WHERE id = $1`, [row.id, title]);
    }
    if (Array.isArray(payload.participantIds)) await setParticipants(row.id, await cleanParticipants(payload.participantIds));
    if (row.is_meeting && "agenda" in payload) await query(`UPDATE event SET agenda = $2 WHERE id = $1`, [row.id, cleanAgenda(payload.agenda)]);
    await logActivity({ userId: session.id, message: `${session.name}이(가) 일정 수정 — "${title}" ${spanLabel(start, end)}` });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}

/** 지우기 — is_active = false (줄은 남긴다) */
export async function DELETE(_req: Request, { params }: { params: { id: string } }) {
  try {
    const got = await load(params.id);
    if (got instanceof NextResponse) return got;
    const { row, session } = got;
    await query(`UPDATE event SET is_active = false WHERE id = $1`, [row.id]);
    await logActivity({ userId: session.id, message: `${session.name}이(가) 일정 삭제 — "${row.title}"` });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}
