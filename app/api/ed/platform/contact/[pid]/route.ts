// 연락처 보기 — GET: 이메일 전체(팀원부터, 열람 기록이 남는다)
import { NextResponse } from "next/server";
import { requireSession } from "@/lib/core/auth";
import { contactInfo } from "@/lib/insight/contact";
import { fail } from "../../_err";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_: Request, { params }: { params: { pid: string } }) {
  try { return NextResponse.json(await contactInfo(await requireSession(), Number(params.pid))); }
  catch (e) { return fail(e); }
}
