// 업무기록 한 줄 — 고치기 · 지우기 · 되살리기(PATCH { restore: true }) (0037). 남의 줄이면 **없는 것처럼** 404 다.
import { NextResponse } from "next/server";
import { requireSession } from "@/lib/core/auth";
import { jsonError } from "@/lib/core/api";
import { deleteEntry, restoreEntry, updateEntry, WorklogInputError } from "@/lib/report/worklog";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const idOf = (v: string) => { const n = Number(v); return Number.isInteger(n) && n > 0 ? n : null; };

export async function PATCH(request: Request, { params }: { params: { id: string } }) {
  try {
    const session = await requireSession();
    const id = idOf(params.id);
    if (!id) return new NextResponse(null, { status: 404 });
    const p = await request.json().catch(() => ({}));
    const entry = p?.restore === true ? await restoreEntry(session.id, id) : await updateEntry(session.id, id, p);
    if (!entry) return new NextResponse(null, { status: 404 });
    return NextResponse.json({ entry });
  } catch (error) {
    if (error instanceof WorklogInputError) return NextResponse.json({ error: error.message }, { status: 400 });
    return jsonError(error);
  }
}

export async function DELETE(_request: Request, { params }: { params: { id: string } }) {
  try {
    const session = await requireSession();
    const id = idOf(params.id);
    if (!id || !(await deleteEntry(session.id, id))) return new NextResponse(null, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}
