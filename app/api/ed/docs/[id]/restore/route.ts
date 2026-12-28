// 휴지통에서 되살리기 — 같이 지운 아래 페이지까지
import { NextResponse } from "next/server";
import { requireSession } from "@/lib/core/auth";
import { restorePage } from "@/lib/docs";
import { fail, idOf } from "../../_err";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(_: Request, { params }: { params: { id: string } }) {
  try {
    const s = await requireSession();
    const id = idOf(params.id); if (!id) return new NextResponse(null, { status: 404 });
    await restorePage(s, id);
    return NextResponse.json({ ok: true });
  } catch (e) { return fail(e); }
}
