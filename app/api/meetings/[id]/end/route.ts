// 회의 끝내기 — 연 사람 · 팀장만. 회의록이 굳고 참석자 업무기록에 한 줄씩 남고, 「문서 › 회의록」 페이지가 생긴다.
import { NextResponse } from "next/server";
import { requireSession } from "@/lib/core/auth";
import { jsonError } from "@/lib/core/api";
import { isLeadUser } from "@/lib/work/task-permission";
import { endMeeting, MeetingError } from "@/lib/meeting";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(_request: Request, { params }: { params: { id: string } }) {
  try {
    const session = await requireSession();
    const id = Number(params.id);
    if (!Number.isInteger(id) || id <= 0) return new NextResponse(null, { status: 404 });
    const r = await endMeeting(id, session.id, isLeadUser(session));
    return NextResponse.json({ ok: true, docPageId: r.docPageId });
  } catch (error) {
    if (error instanceof MeetingError) return NextResponse.json({ error: error.message }, { status: error.status });
    return jsonError(error);
  }
}
