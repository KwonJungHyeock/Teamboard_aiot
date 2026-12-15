"use client";

// 문서 첨부 올리기 — 이미지 · 파일. 회의 자료와 같은 길(운영은 저장소로 바로 50MB, 로컬 개발은 임시 폴더).
// 큰 사진은 올리기 전에 브라우저에서 줄인다(긴 변 2000px) — 문서에 넣는 그림은 그 정도면 충분하고 빨리 뜬다.
import { typeOf, UPLOAD_MAX } from "@/lib/ed/meeting-upload";

export interface Uploaded { url: string; name: string; size: number; type: string }

const safe = (n: string) => n.replace(/[\\/\u0000-\u001f%]/g, "_").replace(/\s+/g, " ").trim().slice(0, 100) || "file";
let mode: Promise<string> | null = null;
const modeOf = (id: number) => (mode ??= fetch(`/api/ed/docs/${id}/upload`, { cache: "no-store" }).then((r) => r.json()).then((d) => String(d.mode)).catch(() => { mode = null; return "none"; }));

/** 큰 사진(jpg · png · webp)을 긴 변 2000px 로 줄인다. gif · 작은 그림은 그대로 */
async function shrink(f: File): Promise<File> {
  if (!/^image\/(jpeg|png|webp)$/.test(f.type) || f.size < 900 * 1024) return f;
  try {
    const bmp = await createImageBitmap(f);
    const scale = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
    if (scale === 1 && f.size < 3 * 1024 * 1024) return f;
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
    c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
    const type = f.type === "image/png" ? "image/png" : "image/jpeg";
    const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, type, 0.86));
    if (!blob || blob.size >= f.size) return f;
    return new File([blob], f.name.replace(/\.(png|jpe?g|webp)$/i, type === "image/png" ? ".png" : ".jpg"), { type });
  } catch { return f; }
}

export async function uploadDocFile(pageId: number, raw: File): Promise<Uploaded> {
  const f = await shrink(raw);
  const name = safe(f.name || "붙여넣은 이미지.png");
  const type = typeOf(f);
  if (!type) throw new Error(`「${name}」 올릴 수 없는 형식입니다`);
  if (f.size > UPLOAD_MAX) throw new Error(`「${name}」 50MB 이하만 올릴 수 있습니다`);
  const m = await modeOf(pageId);
  const fail = async (r: Response) => { const d = await r.json().catch(() => null); throw new Error(d?.error ?? `「${name}」을(를) 올리지 못했습니다`); };
  if (m === "blob") {
    const { upload } = await import("@vercel/blob/client");
    const res = await upload(`docs/${pageId}/${crypto.randomUUID()}-${name.replace(/[^\w.\-가-힣 ]/g, "_").replace(/\s+/g, "_").slice(0, 80)}`, f,
      { access: "private", handleUploadUrl: `/api/ed/docs/${pageId}/upload`, clientPayload: JSON.stringify({ type }), contentType: type } as never);
    const r = await fetch(`/api/ed/docs/${pageId}/files`, { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pathname: (res as { pathname: string }).pathname, name, size: f.size, mime: type }) });
    if (!r.ok) await fail(r);
    return r.json();
  }
  if (m !== "local") throw new Error("파일 저장소가 연결되지 않았습니다. 관리자에게 Vercel Blob 연결을 요청하세요.");
  const r = await fetch(`/api/ed/docs/${pageId}/files?name=${encodeURIComponent(name)}`, { method: "POST", headers: { "content-type": type }, body: f });
  if (!r.ok) await fail(r);
  return r.json();
}

export const sizeText = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)}MB` : `${Math.max(1, Math.round(n / 1024))}KB`);
