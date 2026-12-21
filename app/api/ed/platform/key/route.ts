// 수집 키 — POST: 새로 만든다(관리자). 키는 이번 응답에서 한 번만 보이고, 예전 키는 바로 끊긴다
import { NextResponse } from "next/server";
import { AuthError, getLiveSession } from "@/lib/core/auth";
import { makeKey } from "@/lib/insight/platform";
import { fail } from "../_err";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST() {
  try {
    const live = await getLiveSession();
    if (!live) throw new AuthError(401, "로그인이 필요합니다.");
    return NextResponse.json({ key: await makeKey(live.user) });
  } catch (e) { return fail(e); }
}
