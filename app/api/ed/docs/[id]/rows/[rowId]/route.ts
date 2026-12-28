// 시트 줄 하나 — PATCH { cells } (보낸 칸만 합친다) / DELETE (소프트) / POST { restore: true } 지운 줄 되살리기(「되돌리기」)
import { NextResponse } from "next/server";
import { requireSession } from "@/lib/core/auth";
import { removeRow, restoreRow, updateRow } from "@/lib/docs";
import { fail, idOf } from "../../../_err";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function PATCH(request: Request, { params }: { params: { id: string; rowId: string } }) {
  try {
    const s = await requireSession();
    const id = idOf(params.id), rowId = idOf(params.rowId); if (!id || !rowId) return new NextResponse(null, { status: 404 });
    const b = await request.json().catch(() => ({})) as Record<string, unknown>;
    return NextResponse.json({ cells: await updateRow(s, id, rowId, b.cells) });
  } catch (e) { return fail(e); }
}
export async function DELETE(_: Request, { params }: { params: { id: string; rowId: string } }) {
  try {
    const s = await requireSession();
    const id = idOf(params.id), rowId = idOf(params.rowId); if (!id || !rowId) return new NextResponse(null, { status: 404 });
    await removeRow(s, id, rowId);
    return NextResponse.json({ ok: true });
  } catch (e) { return fail(e); }
}
export async function POST(request: Request, { params }: { params: { id: string; rowId: string } }) {
  try {
    const s = await requireSession();
    const id = idOf(params.id), rowId = idOf(params.rowId); if (!id || !rowId) return new NextResponse(null, { status: 404 });
    const b = await request.json().catch(() => ({})) as Record<string, unknown>;
    if (b.restore !== true) return NextResponse.json({ error: "할 수 없는 일입니다." }, { status: 400 });
    return NextResponse.json({ row: await restoreRow(s, id, rowId) });
  } catch (e) { return fail(e); }
}
