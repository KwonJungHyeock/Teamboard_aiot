// 달력 앱 연결(.ics) — 내 구독 주소 관리. GET: 연결돼 있나 / POST: 새 주소 만들기(예전 주소는 끊김) / DELETE: 연결 끊기.
// 주소는 POST 응답에서 한 번만 보인다(DB 에는 열쇠의 sha256 만). Claude 를 거친 세션은 주소를 만들거나 끊지 않는다.
import { NextResponse } from "next/server";
import { requireSession } from "@/lib/core/auth";
import { jsonError } from "@/lib/core/api";
import { viaClaude } from "@/lib/ai/claude-guard";
import { FEED_PATH, feedStatus, regenerateFeed, revokeFeed } from "@/lib/home/calendar-feed";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const s = await requireSession();
    return NextResponse.json(await feedStatus(s.id));
  } catch (e) { return jsonError(e); }
}

export async function POST(request: Request) {
  try {
    const s = await requireSession();
    if (viaClaude(s)) return NextResponse.json({ error: "달력 연결 주소는 앱 화면에서 직접 만들어 주세요." }, { status: 403 });
    const token = await regenerateFeed(s.id);
    const origin = new URL(request.url).origin;
    return NextResponse.json({ url: `${origin}${FEED_PATH}/${token}.ics`, ...(await feedStatus(s.id)) });
  } catch (e) { return jsonError(e); }
}

export async function DELETE() {
  try {
    const s = await requireSession();
    if (viaClaude(s)) return NextResponse.json({ error: "달력 연결 끊기는 앱 화면에서 해 주세요." }, { status: 403 });
    await revokeFeed(s.id);
    return NextResponse.json(await feedStatus(s.id));
  } catch (e) { return jsonError(e); }
}
