// 표 줄 더하기 — POST { rows: [{열id: 값}, …] } (붙여넣기 · CSV 는 여러 줄) 또는 { cells } 한 줄
import { NextResponse } from "next/server";
import { requireSession } from "@/lib/core/auth";
import { addRows } from "@/lib/docs";
import { fail, idOf } from "../../_err";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request, { params }: { params: { id: string } }) {
  try {
    const s = await requireSession();
    const id = idOf(params.id); if (!id) return new NextResponse(null, { status: 404 });
    const b = await request.json().catch(() => ({})) as Record<string, unknown>;
    const list = Array.isArray(b.rows) ? b.rows : [b.cells ?? {}];
    return NextResponse.json({ rows: await addRows(s, id, list) });
  } catch (e) { return fail(e); }
}
