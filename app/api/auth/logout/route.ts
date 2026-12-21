import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { SESSION_COOKIE, sessionProblem } from "@/lib/core/auth";
import { safeNext } from "@/lib/nav/routes";

export const runtime = "nodejs";

export async function POST() {
  const response = NextResponse.json({ ok: true });
  response.cookies.set(SESSION_COOKIE, "", { path: "/", maxAge: 0 });
  return response;
}

// GET — 서버측 세션 무효화(만료 · 비활성 계정)에서 쿠키를 지우고 로그인으로 리디렉트.
//
// 화면들이 세션이 없을 때 `?reason=inactive` 로 보내는데, 실제로는 **기간이 끝난** 경우가 많다.
// 그래서 이유는 여기서 쿠키를 보고 다시 정한다: 서명이 맞고 아직 살아 있는 토큰인데 세션이
// 없으면 「비활성화된 계정」, 아니면 「로그인이 만료되었습니다」. `next` 는 같은 사이트 주소만 넘긴다.
export async function GET(request: Request) {
  const url = new URL(request.url);
  const asked = url.searchParams.get("reason");
  const loginUrl = new URL("/login", url.origin);
  if (asked) {
    const reason = asked === "inactive" ? sessionProblem(cookies().get(SESSION_COOKIE)?.value) : asked;
    loginUrl.searchParams.set("reason", reason);
  }
  const next = safeNext(url.searchParams.get("next"));
  if (next) loginUrl.searchParams.set("next", next);
  const response = NextResponse.redirect(loginUrl);
  response.cookies.set(SESSION_COOKIE, "", { path: "/", maxAge: 0 });
  return response;
}
