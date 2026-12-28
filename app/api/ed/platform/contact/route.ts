// 연락 기록 — GET: 팀 현황(날짜별 · 회원별 마지막 · 이번 주 기여) / POST: 남기기 { pid, kind, result, note? }
import { NextResponse } from "next/server";
import { requireSession } from "@/lib/core/auth";
import { viaClaude } from "@/lib/ai/claude-guard";
import { PfError } from "@/lib/insight/platform";
import { contactStats, logContact } from "@/lib/insight/contact";
import { fail } from "../_err";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const s = await requireSession();
    if (viaClaude(s)) throw new PfError("연락 기록은 Claude 연결로 볼 수 없습니다.", 403);
    return NextResponse.json(await contactStats());
  } catch (e) { return fail(e); }
}
export async function POST(request: Request) {
  try { return NextResponse.json(await logContact(await requireSession(), await request.json().catch(() => ({})))); }
  catch (e) { return fail(e); }
}
