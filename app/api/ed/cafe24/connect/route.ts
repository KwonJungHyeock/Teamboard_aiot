// 카페24 연결 시작 — 관리자가 누르면 카페24 승인 화면으로 보낸다. state 는 httpOnly 쿠키(10분)에 두고 콜백에서 맞춘다
import { NextResponse } from "next/server";
import { authorizeUrl, c24Code } from "@/lib/insight/cafe24";
import { back, me, redirectUri } from "../_c24";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const { url, state } = authorizeUrl(await me(), redirectUri(request));
    const res = NextResponse.redirect(url);
    res.cookies.set("cf24_state", state, { httpOnly: true, secure: true, sameSite: "lax", path: "/api/ed/cafe24", maxAge: 600 });
    return res;
  } catch (e) { return NextResponse.redirect(back(request, c24Code(e))); }
}
