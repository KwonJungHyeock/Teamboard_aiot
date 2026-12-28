// 문서 첨부 읽기 — 그 페이지를 볼 수 있는 사람만. ?dl=1 이면 원래 이름으로 내려받기
import { NextResponse } from "next/server";
import { requireSession } from "@/lib/core/auth";
import { blobEnabled, buildBlobResponse, getPrivate } from "@/lib/files/blob";
import { localMode, readLocal } from "@/lib/report/files";
import { canSeeFile, docIdOfPath } from "@/lib/docs";
import { fail, idOf } from "../../../_err";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: { id: string; key: string } }) {
  try {
    const s = await requireSession();
    const id = idOf(params.id); if (!id) return new NextResponse(null, { status: 404 });
    const key = decodeURIComponent(params.key);
    const pathname = `docs/${id}/${key}`;
    if (docIdOfPath(pathname) !== id || !(await canSeeFile(s.id, id))) return new NextResponse(null, { status: 404 });
    const name = key.replace(/^[0-9a-f-]{36}-/i, "");
    const disp = new URL(request.url).searchParams.get("dl") ? `attachment; filename*=UTF-8''${encodeURIComponent(name.replace(/[\r\n"]/g, ""))}` : null;
    if (blobEnabled()) {
      const r = await getPrivate(pathname, request.headers.get("if-none-match"));
      if (!r) return new NextResponse(null, { status: 404 });
      const res = buildBlobResponse(r as Parameters<typeof buildBlobResponse>[0]);
      if (disp) res.headers.set("Content-Disposition", disp);
      return res;
    }
    if (!localMode()) return new NextResponse(null, { status: 404 });
    const l = await readLocal(pathname);
    if (!l) return new NextResponse(null, { status: 404 });
    return new NextResponse(new Uint8Array(l.body), { headers: { "Content-Type": l.type, "Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff", ...(disp ? { "Content-Disposition": disp } : {}) } });
  } catch (e) { return fail(e); }
}
