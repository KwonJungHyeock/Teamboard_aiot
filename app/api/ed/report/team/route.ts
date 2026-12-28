// 월간 · 주간 보고 「팀원 보고 확인」 — 팀원 전부의 그 기간 상태(팀장 · 관리자만). 확인 · 코멘트는 `/api/monthly/:id` PATCH.
import { NextResponse } from "next/server";
import { requireSession } from "@/lib/core/auth";
import { jsonError } from "@/lib/core/api";
import { hasLead } from "@/lib/core/types";
import { checkPeriod, MonthlyError, teamStatus } from "@/lib/report/monthly";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const s = await requireSession();
    if (!(hasLead(s.role) || s.adminGrant)) return NextResponse.json({ error: "팀장만 봅니다." }, { status: 403 });
    const month = checkPeriod(new URL(request.url).searchParams.get("m"));
    return NextResponse.json({ month, team: await teamStatus(month, s.id) });
  } catch (e) {
    return e instanceof MonthlyError ? NextResponse.json({ error: e.message }, { status: e.status }) : jsonError(e);
  }
}
