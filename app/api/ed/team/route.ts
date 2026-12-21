// 팀 소개 — GET 보기 · PUT { intro } 슬로건(팀장 · 관리자) · PUT { setup } 사람 정하기(팀장 · 관리자) · PUT { id, profile } 한 사람 소개(본인 또는 팀장 · 관리자)
import { NextResponse } from "next/server";
import { AuthError, getLiveSession } from "@/lib/core/auth";
import { jsonError } from "@/lib/core/api";
import { getTeam, setIntro, setProfile, setSetup, TeamError } from "@/lib/home/team";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const fail = (e: unknown) => e instanceof TeamError ? NextResponse.json({ error: e.message }, { status: e.status }) : jsonError(e);

export async function GET() {
  try {
    const live = await getLiveSession();
    if (!live) throw new AuthError(401, "로그인이 필요합니다.");
    return NextResponse.json(await getTeam(live.user));
  } catch (e) { return fail(e); }
}

export async function PUT(request: Request) {
  try {
    const live = await getLiveSession();
    if (!live) throw new AuthError(401, "로그인이 필요합니다.");
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    if (body.intro !== undefined) return NextResponse.json({ intro: await setIntro(live.user, body.intro) });
    if (body.setup !== undefined) { await setSetup(live.user, body.setup); return NextResponse.json({ ok: true }); }
    return NextResponse.json({ profile: await setProfile(live.user, body) });
  } catch (e) { return fail(e); }
}
