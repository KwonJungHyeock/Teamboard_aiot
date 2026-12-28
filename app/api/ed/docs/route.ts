// 문서 — GET: 나무(볼 수 있는 살아 있는 페이지) · ?trash=1 휴지통 · ?q= 찾기 / POST: 새 페이지 { kind: page|db, parentId?, title?, visibility? }
import { NextResponse } from "next/server";
import { requireSession } from "@/lib/core/auth";
import { createPage, listTrash, listTree, search } from "@/lib/docs";
import { fail } from "./_err";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const s = await requireSession();
    const u = new URL(request.url);
    if (u.searchParams.get("trash") === "1") return NextResponse.json({ trash: await listTrash(s.id) });
    const q = u.searchParams.get("q");
    if (q !== null) return NextResponse.json({ results: await search(s.id, q) });
    return NextResponse.json({ pages: await listTree(s.id), me: { id: s.id, write: s.role !== "viewer" } });
  } catch (e) { return fail(e); }
}
export async function POST(request: Request) {
  try {
    const s = await requireSession();
    return NextResponse.json({ id: await createPage(s, await request.json().catch(() => ({}))) });
  } catch (e) { return fail(e); }
}
