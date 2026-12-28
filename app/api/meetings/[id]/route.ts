// 회의 하나 — 읽기 · 항목 올리기 · 모두에게 띄우기(PATCH { present: 항목 번호 | null }). 읽을 때마다 「여기 있다」를 남긴다(열린 회의일 때만).
// 연 사람 · 팀장: 이름 고치기(PATCH { title }) · 지우기(DELETE, 소프트) · 되살리기(PATCH { restore: true }).
import { NextResponse } from "next/server";
import { requireSession } from "@/lib/core/auth";
import { jsonError } from "@/lib/core/api";
import { isLeadUser } from "@/lib/work/task-permission";
import { viaClaude } from "@/lib/ai/claude-guard";
import { addItem, deleteMeeting, getMeeting, heartbeat, MeetingError, renameMeeting, restoreMeeting, setPresent } from "@/lib/meeting";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const idOf = (v: string) => { const n = Number(v); return Number.isInteger(n) && n > 0 ? n : null; };

export async function GET(request: Request, { params }: { params: { id: string } }) {
  try {
    const session = await requireSession();
    const id = idOf(params.id);
    if (!id) return new NextResponse(null, { status: 404 });
    // `?look=1` 은 목록에서 들여다보는 것 — 참석으로 치지 않는다
    if (new URL(request.url).searchParams.get("look") !== "1") await heartbeat(id, session.id);
    const m = await getMeeting(id);
    if (!m) return new NextResponse(null, { status: 404 });
    return NextResponse.json({ meeting: m, me: session.id });
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request, { params }: { params: { id: string } }) {
  try {
    const session = await requireSession();
    const id = idOf(params.id);
    if (!id) return new NextResponse(null, { status: 404 });
    return NextResponse.json({ id: await addItem(id, session.id, await request.json().catch(() => ({}))) });
  } catch (error) {
    if (error instanceof MeetingError) return NextResponse.json({ error: error.message }, { status: error.status });
    return jsonError(error);
  }
}

export async function PATCH(request: Request, { params }: { params: { id: string } }) {
  try {
    const session = await requireSession();
    const id = idOf(params.id);
    if (!id) return new NextResponse(null, { status: 404 });
    const p = await request.json().catch(() => ({}));
    if ("title" in p || p.restore === true) {
      if (viaClaude(session)) return NextResponse.json({ error: "회의 이름 고치기 · 되살리기는 앱 화면에서 해 주세요." }, { status: 403 });
      if (p.restore === true) await restoreMeeting(id, session.id, isLeadUser(session));
      else await renameMeeting(id, session.id, isLeadUser(session), p.title);
      return NextResponse.json({ ok: true });
    }
    if (!("present" in p)) return NextResponse.json({ error: "할 수 없는 일입니다." }, { status: 400 });
    await setPresent(id, session.id, p.present);
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof MeetingError) return NextResponse.json({ error: error.message }, { status: error.status });
    return jsonError(error);
  }
}

export async function DELETE(_request: Request, { params }: { params: { id: string } }) {
  try {
    const session = await requireSession();
    const id = idOf(params.id);
    if (!id) return new NextResponse(null, { status: 404 });
    if (viaClaude(session)) return NextResponse.json({ error: "회의 지우기는 앱 화면에서 해 주세요." }, { status: 403 });
    await deleteMeeting(id, session.id, isLeadUser(session));
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof MeetingError) return NextResponse.json({ error: error.message }, { status: error.status });
    return jsonError(error);
  }
}
