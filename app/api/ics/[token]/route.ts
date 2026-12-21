// 달력 구독 주소(.ics) — 구글 · 아이폰 달력이 몇 시간마다 읽는다. 로그인 대신 주소 안의 비밀 열쇠로 그 사람을 알아본다.
// 담는 것: 팀 일정 · 그 사람의 업무 기한뿐(고객상담 · 고객 정보 없음). 열쇠가 틀리거나 끊겼으면 404.
import { NextResponse } from "next/server";
import { buildFeed } from "@/lib/home/calendar-feed";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: { token: string } }) {
  try {
    const body = await buildFeed(decodeURIComponent(params.token), new URL(request.url).origin);
    if (!body) return new NextResponse("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
    return new NextResponse(body, {
      headers: {
        "Content-Type": "text/calendar; charset=utf-8",
        "Content-Disposition": 'inline; filename="teamboard.ics"',
        "Cache-Control": "private, no-store",
        "X-Robots-Tag": "noindex",
      },
    });
  } catch {
    return new NextResponse("Error", { status: 500 });
  }
}
