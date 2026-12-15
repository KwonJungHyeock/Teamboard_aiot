"use client";

// 업무 첨부 올리기 (2026-12 점검) — 문서 화면과 같은 길(운영은 저장소로 바로 50MB, 로컬 개발은 임시 폴더).
import { typeOf, UPLOAD_MAX } from "@/lib/ed/meeting-upload";

const safe = (n: string) => n.replace(/[\\/\u0000-\u001f%]/g, "_").replace(/\s+/g, " ").trim().slice(0, 100) || "file";
let mode: Promise<string> | null = null;
const modeOf = (id: number) => (mode ??= fetch(`/api/tasks/${id}/upload`, { cache: "no-store" }).then((r) => r.json()).then((d) => String(d.mode)).catch(() => { mode = null; return "none"; }));

export async function uploadTaskFile(taskId: number, f: File): Promise<void> {
  const name = safe(f.name || "붙여넣은 파일");
  const type = typeOf(f);
  if (!type) throw new Error(`「${name}」 올릴 수 없는 형식입니다`);
  if (f.size > UPLOAD_MAX) throw new Error(`「${name}」 50MB 이하만 올릴 수 있습니다`);
  const m = await modeOf(taskId);
  const fail = async (r: Response) => { const d = await r.json().catch(() => null); throw new Error(d?.error ?? `「${name}」을(를) 올리지 못했습니다`); };
  if (m === "blob") {
    const { upload } = await import("@vercel/blob/client");
    const res = await upload(`taskfiles/${taskId}/${crypto.randomUUID()}-${name.replace(/[^\w.\-가-힣 ]/g, "_").replace(/\s+/g, "_").slice(0, 80)}`, f,
      { access: "private", handleUploadUrl: `/api/tasks/${taskId}/upload`, clientPayload: JSON.stringify({ type }), contentType: type } as never);
    const r = await fetch(`/api/tasks/${taskId}/files`, { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pathname: (res as { pathname: string }).pathname, name, size: f.size, mime: type }) });
    if (!r.ok) await fail(r);
    return;
  }
  if (m !== "local") throw new Error("파일 저장소가 연결되지 않았습니다. 관리자에게 저장소 연결을 요청하세요.");
  const r = await fetch(`/api/tasks/${taskId}/files?name=${encodeURIComponent(name)}`, { method: "POST", headers: { "content-type": type }, body: f });
  if (!r.ok) await fail(r);
}

export const sizeText = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)}MB` : `${Math.max(1, Math.round(n / 1024))}KB`);
