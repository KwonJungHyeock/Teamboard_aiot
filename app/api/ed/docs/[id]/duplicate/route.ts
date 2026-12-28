// 페이지 복제 — 아래 페이지 · 표 줄까지. 새 맨 위 페이지 번호를 돌려준다
import { NextResponse } from "next/server";
import { requireSession } from "@/lib/core/auth";
import { duplicatePage } from "@/lib/docs";
import { fail, idOf } from "../../_err";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(_: Request, { params }: { params: { id: string } }) {
  try {
    const s = await requireSession();
    const id = idOf(params.id); if (!id) return new NextResponse(null, { status: 404 });
    return NextResponse.json({ id: await duplicatePage(s, id) });
  } catch (e) { return fail(e); }
}
