// 학교 지역 — PUT { school, region } (관리자). region 이 비면 지운다. 이름으로 시도를 못 읽는 학교만 고른다
import { NextResponse } from "next/server";
import { AuthError, getLiveSession } from "@/lib/core/auth";
import { setRegion } from "@/lib/insight/platform";
import { fail } from "../_err";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function PUT(request: Request) {
  try {
    const live = await getLiveSession();
    if (!live) throw new AuthError(401, "로그인이 필요합니다.");
    return NextResponse.json({ regions: await setRegion(live.user, await request.json().catch(() => ({}))) });
  } catch (e) { return fail(e); }
}
