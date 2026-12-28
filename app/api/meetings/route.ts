// 회의실 — 목록(?q= 이름 · 날짜 찾기, ?before= 더 보기) · 열기 (0038). 회의는 팀 것이라 팀원 누구나 본다.
import { NextResponse } from "next/server";
import { requireSession } from "@/lib/core/auth";
import { jsonError } from "@/lib/core/api";
import { searchMeetings, notifyMeetingStarted, startMeeting, MeetingError } from "@/lib/meeting";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    await requireSession();
    const u = new URL(request.url).searchParams;
    return NextResponse.json(await searchMeetings({ q: u.get("q") ?? "", before: u.get("before") ?? undefined }));
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request) {
  try {
    const session = await requireSession();
    const payload = await request.json().catch(() => ({}));
    const id = await startMeeting(session.id, payload.title);
    // 팀 전원(연 사람 빼고)에게 「회의가 열렸습니다」 — 앱 알림 + 기기 알림(0041). 누르면 바로 그 회의로
    await notifyMeetingStarted(id, session.id, session.name);
    return NextResponse.json({ id });
  } catch (error) {
    if (error instanceof MeetingError) return NextResponse.json({ error: error.message }, { status: error.status });
    return jsonError(error);
  }
}
