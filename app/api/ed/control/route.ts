// 업무 현황 — 팀원(마지막 활동 · 최근 활동) · 목표 미니바. 업무는 `/api/tasks` 에서 센다.
import { NextResponse } from "next/server";
import { requireSession } from "@/lib/core/auth";
import { jsonError } from "@/lib/core/api";
import { getMonitor } from "@/lib/work/monitor";
import { hasLead } from "@/lib/core/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const s = await requireSession();
    // 사용 현황(최근 7일)은 팀장 · 관리자만
    return NextResponse.json(await getMonitor(s.id, hasLead(s.role) || !!s.adminGrant));
  } catch (error) { return jsonError(error); }
}
