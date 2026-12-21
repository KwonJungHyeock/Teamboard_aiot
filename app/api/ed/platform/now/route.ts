// 현황 10분 묶음 — GET: 가장 최근에 받은 가벼운 묶음(LiveBundle). 받는 길(2단계) 전에는 늘 { live: null } 이고,
//   화면은 새벽 묶음으로 「어제 하루」를 보인다(lib/insight/now.ts). 뷰어 · Claude 세션은 사람 목록을 보지 않는다.
import { NextResponse } from "next/server";
import { requireSession } from "@/lib/core/auth";
import { viaClaude } from "@/lib/ai/claude-guard";
import type { LiveBundle } from "@/lib/insight/now";
import { fail } from "../_err";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const s = requireSession();
    const live: LiveBundle | null = null;
    return NextResponse.json({ live: s.role === "viewer" || viaClaude(s) ? null : live });
  } catch (e) { return fail(e); }
}
