// 최근 활동 — LIVE 줄을 누르면 열리는 옆 창이 읽는다(2026-12 점검).
//   ?scope=team (기본) — 팀원들이 한 일. 남의 개인 업무 줄 · 보안 · 시스템 줄은 빠진다(LIVE 줄과 같은 거르개)
//   ?scope=me          — 내가 한 일만
import { NextResponse } from "next/server";
import { requireSession } from "@/lib/core/auth";
import { humanizeActivity, isTestLine, recentActivity } from "@/lib/activity";
import { jsonError } from "@/lib/core/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const session = await requireSession();
    const mine = new URL(request.url).searchParams.get("scope") === "me";
    const rows = (await recentActivity(mine ? 50 : 80, mine ? session.id : undefined, session.id))
      .filter((r) => r.user_name && r.level !== "warn" && r.level !== "error" && !isTestLine(r.message))
      .slice(0, 50);
    return NextResponse.json({
      entries: rows.map((r) => ({ id: r.id, who: r.user_name, message: humanizeActivity(r.message), at: r.created_at, taskId: r.task_id })),
    });
  } catch (error) {
    return jsonError(error);
  }
}
