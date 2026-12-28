// 업무 첨부 읽기 (2026-12 점검) — 그 업무를 볼 수 있는 사람만. ?dl=1 이면 원래 이름으로 내려받기
import { NextResponse } from "next/server";
import { requireSession } from "@/lib/core/auth";
import { jsonError } from "@/lib/core/api";
import { blobEnabled, buildBlobResponse, getPrivate } from "@/lib/files/blob";
import { localMode, readLocal } from "@/lib/report/files";
import { fileForRead } from "@/lib/work/task-file";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: { id: string; fid: string } }) {
  try {
    const s = await requireSession();
    const id = Number(params.id), fid = Number(params.fid);
    if (!Number.isInteger(id) || !Number.isInteger(fid)) return new NextResponse(null, { status: 404 });
    const f = await fileForRead(s.id, id, fid);
    if (!f) return new NextResponse(null, { status: 404 });
    const disp = new URL(request.url).searchParams.get("dl") ? `attachment; filename*=UTF-8''${encodeURIComponent(f.name.replace(/[\r\n"]/g, ""))}` : null;
    if (blobEnabled()) {
      const r = await getPrivate(f.pathname, request.headers.get("if-none-match"));
      if (!r) return new NextResponse(null, { status: 404 });
      const res = buildBlobResponse(r as Parameters<typeof buildBlobResponse>[0]);
      if (disp) res.headers.set("Content-Disposition", disp);
      return res;
    }
    if (!localMode()) return new NextResponse(null, { status: 404 });
    const l = await readLocal(f.pathname);
    if (!l) return new NextResponse(null, { status: 404 });
    return new NextResponse(new Uint8Array(l.body), { headers: { "Content-Type": l.type, "Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff", ...(disp ? { "Content-Disposition": disp } : {}) } });
  } catch (e) { return jsonError(e); }
}
