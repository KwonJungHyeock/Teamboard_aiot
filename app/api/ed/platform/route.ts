// 플랫폼 현황 — GET: 마지막으로 받은 플랫폼 데이터(고객 · 이용권 · 클래스 · 키트 · 날짜별 숫자)
import { NextResponse } from "next/server";
import { requireSession } from "@/lib/core/auth";
import { getView } from "@/lib/insight/platform";
import { fail } from "./_err";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try { return NextResponse.json(await getView(await requireSession())); }
  catch (e) { return fail(e); }
}
