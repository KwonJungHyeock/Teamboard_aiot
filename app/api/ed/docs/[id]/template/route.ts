// 빈 글 페이지에 템플릿 적용 — POST { key } (설문조사 현황 · 이벤트 기획 · 회의록 · 주간 업무 기록)
import { NextResponse } from "next/server";
import { requireSession } from "@/lib/core/auth";
import { applyTemplate } from "@/lib/docs";
import { fail, idOf } from "../../_err";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request, { params }: { params: { id: string } }) {
  try {
    const s = await requireSession();
    const id = idOf(params.id); if (!id) return new NextResponse(null, { status: 404 });
    const b = await request.json().catch(() => ({})) as Record<string, unknown>;
    await applyTemplate(s, id, b.key);
    return NextResponse.json({ ok: true });
  } catch (e) { return fail(e); }
}
