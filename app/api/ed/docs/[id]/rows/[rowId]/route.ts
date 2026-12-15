// 표 줄 하나 — PATCH { cells } (보낸 칸만 합친다) / DELETE (소프트)
import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { removeRow, updateRow } from "@/lib/docs";
import { fail, idOf } from "../../../_err";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function PATCH(request: Request, { params }: { params: { id: string; rowId: string } }) {
  try {
    const s = requireSession();
    const id = idOf(params.id), rowId = idOf(params.rowId); if (!id || !rowId) return new NextResponse(null, { status: 404 });
    const b = await request.json().catch(() => ({})) as Record<string, unknown>;
    return NextResponse.json({ cells: await updateRow(s, id, rowId, b.cells) });
  } catch (e) { return fail(e); }
}
export async function DELETE(_: Request, { params }: { params: { id: string; rowId: string } }) {
  try {
    const s = requireSession();
    const id = idOf(params.id), rowId = idOf(params.rowId); if (!id || !rowId) return new NextResponse(null, { status: 404 });
    await removeRow(s, id, rowId);
    return NextResponse.json({ ok: true });
  } catch (e) { return fail(e); }
}
