// 고객상담 한 건 — GET: 상세 + 연락 기록 / PATCH: 칸 고치기 / DELETE: 지우기(소프트, 등록한 사람 · 팀장)
import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { getConsult, mustSee, removeConsult, updateConsult } from "@/lib/consult";
import { fail } from "../_err";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const idOf = (v: string) => { const n = Number(v); return Number.isInteger(n) && n > 0 ? n : null; };

export async function GET(_: Request, { params }: { params: { id: string } }) {
  try {
    const s = requireSession(); mustSee(s);
    const id = idOf(params.id); if (!id) return new NextResponse(null, { status: 404 });
    const d = await getConsult(id);
    return d ? NextResponse.json(d) : NextResponse.json({ error: "상담을 찾지 못했습니다." }, { status: 404 });
  } catch (e) { return fail(e); }
}
export async function PATCH(request: Request, { params }: { params: { id: string } }) {
  try {
    const s = requireSession();
    const id = idOf(params.id); if (!id) return new NextResponse(null, { status: 404 });
    await updateConsult(s, id, await request.json().catch(() => ({})));
    return NextResponse.json({ ok: true });
  } catch (e) { return fail(e); }
}
export async function DELETE(_: Request, { params }: { params: { id: string } }) {
  try {
    const s = requireSession();
    const id = idOf(params.id); if (!id) return new NextResponse(null, { status: 404 });
    await removeConsult(s, id);
    return NextResponse.json({ ok: true });
  } catch (e) { return fail(e); }
}
