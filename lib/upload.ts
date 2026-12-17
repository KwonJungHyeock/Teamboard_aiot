// 이미지 업로드 (클라이언트) — Private Blob 라우트 경유 (MD-P-2026-014a).
// 반환값은 공개 URL이 아니라 pathname 이다. 화면에는 blobSrc(pathname) 로 만든 라우트 경로를 쓴다.
export interface UploadedImage {
  pathname: string;
  name: string;
  size: number;
  contentType: string;
}

export type UploadScope = { kind: "project" | "task" | "review" | "signal" | "worklog"; id: number };

/** 화면에서 쓰는 이미지 경로. blob 원본 URL은 절대 노출하지 않는다. */
export function blobSrc(pathname: string): string {
  return `/api/blob?pathname=${encodeURIComponent(pathname)}`;
}

