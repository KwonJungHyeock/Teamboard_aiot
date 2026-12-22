// 카페24 승인 뒤 돌아오는 곳 — 개발자센터 Redirect URI 에 이 주소를 그대로 넣는다(…/api/ed/cafe24/callback)
//   state 쿠키 · iss(쇼핑몰) 확인 → 코드를 토큰으로 바꿔 암호화 저장 → 원본 › 구매로. 주소에는 결과 코드만 싣는다
import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { c24Code, finishConnect } from "@/lib/insight/cafe24";
import { back, me, redirectUri } from "../_c24";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const u = new URL(request.url);
  let code = "ok";
  try {
    await finishConnect(await me(), {
      code: u.searchParams.get("code"), state: u.searchParams.get("state"), iss: u.searchParams.get("iss"),
      cookieState: cookies().get("cf24_state")?.value ?? null, redirectUri: redirectUri(request),
    });
  } catch (e) { code = c24Code(e); }
  const res = NextResponse.redirect(back(request, code));
  res.cookies.set("cf24_state", "", { httpOnly: true, secure: true, sameSite: "lax", path: "/api/ed/cafe24", maxAge: 0 });
  return res;
}
