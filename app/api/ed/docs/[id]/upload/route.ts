// 문서 첨부 올리기 — 운영(Blob): 브라우저가 저장소로 바로(최대 50MB), 여기서는 토큰만. 로컬 개발: { mode: "local" }
// 올린 뒤 화면이 POST …/files { pathname, name, size, mime } 로 주소를 받는다.
import { NextResponse } from "next/server";
import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { requireSession } from "@/lib/core/auth";
import { jsonError } from "@/lib/core/api";
import { blobEnabled } from "@/lib/files/blob";
import { localMode } from "@/lib/report/files";
import { MEETING_TYPES } from "@/lib/meeting";
import { canUpload, DOC_FILE_MAX, docIdOfPath } from "@/lib/docs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({ mode: blobEnabled() ? "blob" : localMode() ? "local" : "none", max: DOC_FILE_MAX });
}

export async function POST(request: Request, { params }: { params: { id: string } }) {
  try {
    const id = Number(params.id);
    const body = (await request.json()) as HandleUploadBody;
    const res = await handleUpload({
      body, request,
      onBeforeGenerateToken: async (pathname, clientPayload) => {
        const s = await requireSession();
        const type = String(JSON.parse(clientPayload ?? "{}").type ?? "");
        if (docIdOfPath(pathname) !== id || !MEETING_TYPES[type]) throw new Error("올릴 수 없는 파일입니다.");
        await canUpload(s, id);
        return { allowedContentTypes: [type], maximumSizeInBytes: DOC_FILE_MAX, addRandomSuffix: false };
      },
      onUploadCompleted: async () => { /* 주소는 화면이 …/files 로 받는다 */ },
    });
    return NextResponse.json(res);
  } catch (e) {
    if (e instanceof Error && !("status" in e)) return NextResponse.json({ error: e.message }, { status: 400 });
    return jsonError(e);
  }
}
