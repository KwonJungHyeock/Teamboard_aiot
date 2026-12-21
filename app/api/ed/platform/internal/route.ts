// 내부 계정 — PUT { domains?: string[] } 또는 { id, internal: boolean } (관리자). 우리 팀 · 테스트 계정을 고객 숫자에서 뺀다
import { NextResponse } from "next/server";
import { AuthError, getLiveSession } from "@/lib/core/auth";
import { setInternal } from "@/lib/insight/platform";
import { fail } from "../_err";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function PUT(request: Request) {
  try {
    const live = await getLiveSession();
    if (!live) throw new AuthError(401, "로그인이 필요합니다.");
    return NextResponse.json({ internal: await setInternal(live.user, await request.json().catch(() => ({}))) });
  } catch (e) { return fail(e); }
}
