// 세션 연장 — 화면을 쓰는 동안 Frame 이 가끔 부른다(2026-12 점검 「로그인 만료」).
// 살아 있는 계정만(getLiveSession), Claude 를 거친 세션은 안 늘린다, 처음 로그인부터 30일까지만.
import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getLiveSession, renewSessionToken, SESSION_COOKIE, SESSION_COOKIE_OPTS } from "@/lib/core/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST() {
  const live = await getLiveSession();
  if (!live) return NextResponse.json({ error: "로그인이 만료되었습니다." }, { status: 401 });
  const token = cookies().get(SESSION_COOKIE)?.value ?? "";
  const next = renewSessionToken(token, live.user);
  const res = NextResponse.json({ renewed: !!next });
  if (next) res.cookies.set(SESSION_COOKIE, next, SESSION_COOKIE_OPTS);
  return res;
}
