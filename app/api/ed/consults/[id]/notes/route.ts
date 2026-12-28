// 고객상담 연락 기록 — POST { body, minutes? }. 접수 상태였으면 진행으로 넘어간다
import { NextResponse } from "next/server";
import { requireSession } from "@/lib/core/auth";
import { addConsultNote } from "@/lib/insight/consult";
import { fail } from "../../_err";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request, { params }: { params: { id: string } }) {
  try {
    const s = await requireSession();
    const id = Number(params.id);
    if (!Number.isInteger(id) || id <= 0) return new NextResponse(null, { status: 404 });
    const b = await request.json().catch(() => ({})) as Record<string, unknown>;
    await addConsultNote(s, id, b.body, b.minutes);
    return NextResponse.json({ ok: true });
  } catch (e) { return fail(e); }
}
