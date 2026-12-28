// 운영 분석 — GET: 설정 + Vercel 비용(3시간 캐시, ?refresh=1 은 관리자) + 응대 시간(30일) / PUT: 설정 바꾸기(관리자)
import { NextResponse } from "next/server";
import { AuthError, getLiveSession, requireSession } from "@/lib/core/auth";
import { isAdmin } from "@/lib/core/types";
import { viaClaude } from "@/lib/ai/claude-guard";
import { PfError } from "@/lib/insight/platform";
import { costView, getSettings, setSettings } from "@/lib/insight/cost-settings";
import { supportStats } from "@/lib/insight/contact";
import { fail } from "../_err";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: Request) {
  try {
    const s = await requireSession();
    if (viaClaude(s)) throw new PfError("운영 분석은 Claude 연결로 볼 수 없습니다. 화면에서 보세요.", 403);
    const force = new URL(request.url).searchParams.get("refresh") === "1" && isAdmin(s);
    const [settings, cost, support] = await Promise.all([getSettings(), costView(force), supportStats().catch(() => null)]);
    return NextResponse.json({ settings, cost, support, admin: isAdmin(s) });
  } catch (e) { return fail(e); }
}
export async function PUT(request: Request) {
  try {
    const live = await getLiveSession();
    if (!live) throw new AuthError(401, "로그인이 필요합니다.");
    return NextResponse.json({ settings: await setSettings(live.user, await request.json().catch(() => ({}))) });
  } catch (e) { return fail(e); }
}
