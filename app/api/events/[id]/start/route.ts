// 회의 예약으로 회의 열기 — POST. 이미 열렸으면 그 회의로(둘이 동시에 눌러도 회의는 하나).
// 누구나 연다(회의는 팀 것). 참석자를 정해 둔 예약이면 참석자에게, 아니면 팀 전원에게 「회의 시작」 알림.
import { NextResponse } from "next/server";
import { requireSession } from "@/lib/core/auth";
import { jsonError } from "@/lib/core/api";
import { MeetingError, startReservedMeeting } from "@/lib/meeting";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(_request: Request, { params }: { params: { id: string } }) {
  try {
    const session = await requireSession();
    const id = Number(params.id);
    if (!Number.isInteger(id) || id <= 0) return new NextResponse(null, { status: 404 });
    return NextResponse.json(await startReservedMeeting(id, session.id, session.name));
  } catch (error) {
    if (error instanceof MeetingError) return NextResponse.json({ error: error.message }, { status: error.status });
    return jsonError(error);
  }
}
