// 고객상담 한 건 — GET: 상세 + 연락 기록 / PATCH: 칸 고치기 · { taskId } 업무로 등록한 업무 붙이기(한 번만) / DELETE: 지우기(소프트, 등록한 사람 · 팀장)
import { NextResponse } from "next/server";
import { requireSession } from "@/lib/core/auth";
import { getConsult, linkConsultTask, mustSee, removeConsult, updateConsult } from "@/lib/insight/consult";
import { logAccess } from "@/lib/core/access-log";
import { fail } from "../_err";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const idOf = (v: string) => { const n = Number(v); return Number.isInteger(n) && n > 0 ? n : null; };

export async function GET(_: Request, { params }: { params: { id: string } }) {
  try {
    const s = await requireSession(); mustSee(s);
    const id = idOf(params.id); if (!id) return new NextResponse(null, { status: 404 });
    const d = await getConsult(id);
    if (d) await logAccess(s.id, "consult_open", { ref: id, n: 1 });
    return d ? NextResponse.json(d) : NextResponse.json({ error: "상담을 찾지 못했습니다." }, { status: 404 });
  } catch (e) { return fail(e); }
}
export async function PATCH(request: Request, { params }: { params: { id: string } }) {
  try {
    const s = await requireSession();
    const id = idOf(params.id); if (!id) return new NextResponse(null, { status: 404 });
    const b = await request.json().catch(() => ({})) as Record<string, unknown>;
    if ("taskId" in b) await linkConsultTask(s, id, b.taskId);
    else await updateConsult(s, id, b);
    return NextResponse.json({ ok: true });
  } catch (e) { return fail(e); }
}
export async function DELETE(_: Request, { params }: { params: { id: string } }) {
  try {
    const s = await requireSession();
    const id = idOf(params.id); if (!id) return new NextResponse(null, { status: 404 });
    await removeConsult(s, id);
    return NextResponse.json({ ok: true });
  } catch (e) { return fail(e); }
}
