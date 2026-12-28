// 문서 첨부 — 두 길.
//   ① JSON { pathname, name, size, mime } — 브라우저가 저장소로 바로 올린 뒤 주소만 받는다
//   ② 파일 본문(?name=) — 로컬 개발은 임시 폴더에, 운영은 함수로 받아 저장소에(4MB)
// 돌려주는 것: { url, name, size, type } — url 은 이 페이지를 볼 수 있는 사람만 연다(…/files/[key])
import { NextResponse } from "next/server";
import { put } from "@vercel/blob";
import { requireSession } from "@/lib/core/auth";
import { blobEnabled, safeName } from "@/lib/files/blob";
import { localMode, putLocal } from "@/lib/report/files";
import { MEETING_TYPES } from "@/lib/meeting";
import { canUpload, DOC_BODY_MAX, DOC_FILE_MAX, docFileUrl, docIdOfPath, newDocPath } from "@/lib/docs";
import { fail, idOf } from "../../_err";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const TYPE_ERR = "이미지 · PDF · 한글 · 오피스 문서 · zip · txt · 영상만 올릴 수 있습니다.";

export async function POST(request: Request, { params }: { params: { id: string } }) {
  try {
    const s = await requireSession();
    const id = idOf(params.id); if (!id) return new NextResponse(null, { status: 404 });
    await canUpload(s, id);
    const type = (request.headers.get("content-type") ?? "").split(";")[0].trim();
    if (type === "application/json") {
      const p = await request.json().catch(() => ({}));
      const pathname = String(p.pathname ?? ""), mime = String(p.mime ?? ""), size = Number(p.size);
      if (docIdOfPath(pathname) !== id) return NextResponse.json({ error: "올린 파일을 찾을 수 없습니다." }, { status: 400 });
      if (!MEETING_TYPES[mime]) return NextResponse.json({ error: TYPE_ERR }, { status: 415 });
      if (!(size > 0) || size > DOC_FILE_MAX) return NextResponse.json({ error: "50MB 이하만 올릴 수 있습니다." }, { status: 413 });
      return NextResponse.json({ url: docFileUrl(pathname), name: String(p.name ?? "file").slice(0, 120), size, type: mime });
    }
    if (!MEETING_TYPES[type]) return NextResponse.json({ error: TYPE_ERR }, { status: 415 });
    const local = localMode();
    if (!local && !blobEnabled()) return NextResponse.json({ error: "파일 저장소가 연결되지 않았습니다." }, { status: 503 });
    const buf = Buffer.from(await request.arrayBuffer());
    if (!buf.byteLength) return NextResponse.json({ error: "빈 파일입니다." }, { status: 400 });
    const max = local ? DOC_FILE_MAX : DOC_BODY_MAX;
    if (buf.byteLength > max) return NextResponse.json({ error: `${max / 1048576}MB 이하만 올릴 수 있습니다.` }, { status: 413 });
    const raw = new URL(request.url).searchParams.get("name") ?? "file";
    const pathname = newDocPath(id, safeName(raw));
    if (local) await putLocal(pathname, buf, type);
    else await put(pathname, buf, { access: "private", contentType: type, addRandomSuffix: false });
    return NextResponse.json({ url: docFileUrl(pathname), name: raw.slice(0, 120), size: buf.byteLength, type });
  } catch (e) { return fail(e); }
}
