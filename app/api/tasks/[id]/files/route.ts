// 업무 첨부 (2026-12 점검) — GET 목록 · POST 올리기(두 길) · DELETE ?file= 빼기(소프트) · PATCH { file, restore } 되살리기.
//   ① JSON { pathname, name, size, mime } — 브라우저가 저장소로 바로 올린 뒤 등록
//   ② 파일 본문(?name=) — 로컬 개발은 임시 폴더에, 운영은 함수로 받아 저장소에(4MB)
import { NextResponse } from "next/server";
import { put } from "@vercel/blob";
import { requireSession } from "@/lib/core/auth";
import { jsonError } from "@/lib/core/api";
import { blobEnabled } from "@/lib/files/blob";
import { localMode, putLocal } from "@/lib/report/files";
import { MEETING_TYPES } from "@/lib/meeting";
import { logActivity } from "@/lib/activity";
import {
  addFile, canAttach, listFiles, newTaskFilePath, removeFile, TASK_BODY_MAX, TASK_FILE_MAX, TaskFileError, taskIdOfPath,
} from "@/lib/work/task-file";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const TYPE_ERR = "이미지 · PDF · 한글 · 오피스 문서 · zip · txt · 영상만 올릴 수 있습니다.";
const fail = (e: unknown) => (e instanceof TaskFileError ? NextResponse.json({ error: e.message }, { status: e.status }) : jsonError(e));
const idOf = (v: string) => { const n = Number(v); return Number.isInteger(n) && n > 0 ? n : null; };

export async function GET(_r: Request, { params }: { params: { id: string } }) {
  try {
    const s = await requireSession();
    const id = idOf(params.id); if (!id) return NextResponse.json({ error: "업무를 찾을 수 없습니다." }, { status: 404 });
    return NextResponse.json({ files: await listFiles(s, id) });
  } catch (e) { return fail(e); }
}

export async function POST(request: Request, { params }: { params: { id: string } }) {
  try {
    const s = await requireSession();
    const id = idOf(params.id); if (!id) return NextResponse.json({ error: "업무를 찾을 수 없습니다." }, { status: 404 });
    await canAttach(s, id);
    const type = (request.headers.get("content-type") ?? "").split(";")[0].trim();
    let file: { pathname: string; name: string; size: number; mime: string };
    if (type === "application/json") {
      const p = await request.json().catch(() => ({}));
      const pathname = String(p.pathname ?? ""), mime = String(p.mime ?? ""), size = Number(p.size);
      if (taskIdOfPath(pathname) !== id) return NextResponse.json({ error: "올린 파일을 찾을 수 없습니다." }, { status: 400 });
      if (!MEETING_TYPES[mime]) return NextResponse.json({ error: TYPE_ERR }, { status: 415 });
      if (!(size > 0) || size > TASK_FILE_MAX) return NextResponse.json({ error: "50MB 이하만 올릴 수 있습니다." }, { status: 413 });
      file = { pathname, name: String(p.name ?? "file"), size, mime };
    } else {
      if (!MEETING_TYPES[type]) return NextResponse.json({ error: TYPE_ERR }, { status: 415 });
      const local = localMode();
      if (!local && !blobEnabled()) return NextResponse.json({ error: "파일 저장소가 연결되지 않았습니다." }, { status: 503 });
      const buf = Buffer.from(await request.arrayBuffer());
      if (!buf.byteLength) return NextResponse.json({ error: "빈 파일입니다." }, { status: 400 });
      const max = local ? TASK_FILE_MAX : TASK_BODY_MAX;
      if (buf.byteLength > max) return NextResponse.json({ error: `${max / 1048576}MB 이하만 올릴 수 있습니다.` }, { status: 413 });
      const raw = new URL(request.url).searchParams.get("name") ?? "file";
      const pathname = newTaskFilePath(id, raw);
      if (local) await putLocal(pathname, buf, type);
      else await put(pathname, buf, { access: "private", contentType: type, addRandomSuffix: false });
      file = { pathname, name: raw, size: buf.byteLength, mime: type };
    }
    const fid = await addFile(s, id, file);
    await logActivity({ userId: s.id, taskId: id, message: `${s.name}이(가) 파일 첨부 — ${file.name.slice(0, 80)}` });
    return NextResponse.json({ id: fid });
  } catch (e) { return fail(e); }
}

export async function DELETE(request: Request, { params }: { params: { id: string } }) {
  try {
    const s = await requireSession();
    const id = idOf(params.id), fid = idOf(new URL(request.url).searchParams.get("file") ?? "");
    if (!id || !fid) return NextResponse.json({ error: "파일을 찾을 수 없습니다." }, { status: 404 });
    await removeFile(s, id, fid);
    return NextResponse.json({ ok: true });
  } catch (e) { return fail(e); }
}

export async function PATCH(request: Request, { params }: { params: { id: string } }) {
  try {
    const s = await requireSession();
    const p = await request.json().catch(() => ({}));
    const id = idOf(params.id), fid = idOf(String(p.file ?? ""));
    if (!id || !fid || p.restore !== true) return NextResponse.json({ error: "파일을 찾을 수 없습니다." }, { status: 404 });
    await removeFile(s, id, fid, true);
    return NextResponse.json({ ok: true });
  } catch (e) { return fail(e); }
}
