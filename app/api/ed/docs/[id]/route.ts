// 문서 한 장 — GET: 본문 · 열 · 줄 · 위 경로(?meta=1 이면 판 번호만 — 열어 둔 화면이 몇 초마다 묻는다) / PATCH: { title, icon, content+baseVersion, schema, visibility, parentId, sortOrder } / DELETE: 휴지통으로
import { NextResponse } from "next/server";
import { requireSession } from "@/lib/core/auth";
import { getPage, pageMeta, trashPage, updatePage } from "@/lib/docs";
import { fail, idOf } from "../_err";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: { id: string } }) {
  try {
    const s = await requireSession();
    const id = idOf(params.id); if (!id) return new NextResponse(null, { status: 404 });
    if (new URL(request.url).searchParams.get("meta") === "1") {
      const m = await pageMeta(id, s.id);
      return m ? NextResponse.json(m) : NextResponse.json({ error: "페이지를 찾지 못했습니다." }, { status: 404 });
    }
    const d = await getPage(id, s.id);
    return d ? NextResponse.json(d) : NextResponse.json({ error: "페이지를 찾지 못했습니다." }, { status: 404 });
  } catch (e) { return fail(e); }
}
export async function PATCH(request: Request, { params }: { params: { id: string } }) {
  try {
    const s = await requireSession();
    const id = idOf(params.id); if (!id) return new NextResponse(null, { status: 404 });
    return NextResponse.json(await updatePage(s, id, await request.json().catch(() => ({}))));
  } catch (e) { return fail(e); }
}
export async function DELETE(_: Request, { params }: { params: { id: string } }) {
  try {
    const s = await requireSession();
    const id = idOf(params.id); if (!id) return new NextResponse(null, { status: 404 });
    return NextResponse.json({ trashed: await trashPage(s, id) });
  } catch (e) { return fail(e); }
}
