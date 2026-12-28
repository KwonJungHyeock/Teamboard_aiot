// 일정 — 조회(캘린더 주·월 뷰) · 팀 일정 등록.
//
// 날짜 · 시각 규칙은 lib/home/event-time.ts 머리말(종일이면 끝은 종료일 다음 날 0시, 시각이 있으면 그 시각).
// 돌려줄 때는 startDate · endDate(종료일 포함) · startTime · endTime 으로 다시 바꿔 준다.
// 2026-12 점검: 시작 시각 · 참석자 · 「회의 예약」(isMeeting — 그 시간에 홈 · 회의에서 바로 연다).
import { NextResponse } from "next/server";
import { requireSession } from "@/lib/core/auth";
import { query, queryOne } from "@/lib/core/db";
import { isoify } from "@/lib/core/time";
import { jsonError } from "@/lib/core/api";
import { logActivity } from "@/lib/activity";
import { md } from "@/lib/core/rules";
import { checkEvent, cleanAgenda, cleanParticipants, EventInputError, isTime, setParticipants, toRange } from "@/lib/home/event-time";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const TZ = "+09:00";
/** 로그용 `(10.29~10.30)` · 하루면 `(10.29)` */
const spanLabel = (start: string, end: string) => `(${md(start)}${end !== start ? `~${md(end)}` : ""})`;

export async function GET(request: Request) {
  try {
    await requireSession();
    const url = new URL(request.url);
    const from = url.searchParams.get("from");
    const to = url.searchParams.get("to");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from ?? "") || !/^\d{4}-\d{2}-\d{2}$/.test(to ?? "")) {
      return NextResponse.json({ error: "from/to(YYYY-MM-DD)가 필요합니다." }, { status: 400 });
    }
    const rows = await query<{
      id: number;
      title: string;
      start_at: string;
      end_at: string;
      start_date: string;
      end_date: string;
      start_time: string;
      end_time: string;
      all_day: boolean;
      is_meeting: boolean;
      meeting_id: number | null;
      meeting_status: string | null;
      color_key: string | null;
      is_team: boolean;
      created_by: number | null;
      created_by_name: string | null;
      participant_ids: number[] | null;
      agenda: string | null;
    }>(
      `SELECT e.id, e.title, e.start_at::text, e.end_at::text, p.color_key, e.is_team,
              to_char(e.start_at AT TIME ZONE 'Asia/Seoul', 'YYYY-MM-DD') AS start_date,
              to_char(GREATEST(e.start_at, e.end_at - interval '1 second') AT TIME ZONE 'Asia/Seoul', 'YYYY-MM-DD') AS end_date,
              to_char(e.start_at AT TIME ZONE 'Asia/Seoul', 'HH24:MI') AS start_time,
              to_char(e.end_at AT TIME ZONE 'Asia/Seoul', 'HH24:MI') AS end_time,
              e.is_meeting, e.meeting_id, mt.status AS meeting_status, e.agenda,
              (e.end_at > e.start_at
                AND (e.start_at AT TIME ZONE 'Asia/Seoul')::time = '00:00'
                AND (e.end_at AT TIME ZONE 'Asia/Seoul')::time = '00:00') AS all_day,
              e.created_by, a.display_name AS created_by_name,
              array_agg(ep.actor_id) FILTER (WHERE ep.actor_id IS NOT NULL) AS participant_ids
       FROM event e
       LEFT JOIN project p ON p.id = e.project_id
       LEFT JOIN actor a ON a.id = e.created_by
       LEFT JOIN event_participant ep ON ep.event_id = e.id AND ep.is_active
       LEFT JOIN meeting mt ON mt.id = e.meeting_id AND mt.is_active
       WHERE e.is_active = true AND e.start_at < $2::timestamptz AND e.end_at > $1::timestamptz
       GROUP BY e.id, p.color_key, a.display_name, mt.status
       ORDER BY e.start_at`,
      [`${from}T00:00:00${TZ}`, `${to}T00:00:00${TZ}`]
    );
    return NextResponse.json({
      events: rows.map((e) => ({
        id: e.id,
        title: e.title,
        startAt: isoify(e.start_at),
        endAt: isoify(e.end_at),
        startDate: e.start_date,
        endDate: e.end_date,
        allDay: e.all_day,
        startTime: e.all_day ? null : e.start_time,
        endTime: e.all_day ? null : e.end_time,
        isMeeting: e.is_meeting,
        meetingId: e.meeting_status ? e.meeting_id : null,
        meetingLive: e.meeting_status === "live",
        colorKey: e.color_key,
        isTeam: e.is_team,
        createdBy: e.created_by,
        createdByName: e.created_by_name,
        participantIds: e.participant_ids ?? [],
        agenda: e.agenda ?? "",
      })),
    });
  } catch (error) {
    return jsonError(error);
  }
}

/**
 * 팀 일정 등록 — { title, startDate, endDate?, startTime?, endTime?, participantIds?, isMeeting?, agenda? }
 * 종료일이 없으면 하루짜리. 시작 시각이 없으면 종일. isMeeting 이면 「회의 예약」(시각이 있어야 한다).
 */
export async function POST(request: Request) {
  try {
    const session = await requireSession();
    const payload = await request.json().catch(() => ({}));
    const title = String(payload.title ?? "").trim();
    const start = payload.startDate;
    const end = payload.endDate ?? start;
    const bad = checkEvent(title, start, end);
    if (bad) return NextResponse.json({ error: bad }, { status: 400 });
    const startTime = isTime(payload.startTime) ? payload.startTime : null;
    const endTime = startTime && isTime(payload.endTime) ? payload.endTime : null;
    const isMeeting = payload.isMeeting === true;
    if (isMeeting && !startTime) return NextResponse.json({ error: "회의 예약은 시작 시각이 필요합니다." }, { status: 400 });

    let range: [string, string];
    try { range = toRange(start, end, startTime, endTime); }
    catch (e) { if (e instanceof EventInputError) return NextResponse.json({ error: e.message }, { status: 400 }); throw e; }
    const row = await queryOne<{ id: number }>(
      `INSERT INTO event (title, start_at, end_at, is_team, created_by, is_meeting, agenda)
       VALUES ($1, $2::timestamptz, $3::timestamptz, true, $4, $5, $6) RETURNING id`,
      [title, range[0], range[1], session.id, isMeeting, isMeeting ? cleanAgenda(payload.agenda) : null]
    );
    const people = await cleanParticipants(payload.participantIds);
    if (people.length) await setParticipants(row!.id, people);
    await logActivity({ userId: session.id, message: `${session.name}이(가) ${isMeeting ? "회의 예약" : "일정 등록"} — "${title}" ${spanLabel(start, end)}${startTime ? ` ${startTime}` : ""}` });
    return NextResponse.json({ id: row!.id });
  } catch (error) {
    return jsonError(error);
  }
}
