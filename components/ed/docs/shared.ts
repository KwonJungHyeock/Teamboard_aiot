"use client";

// 문서 화면들이 같이 쓰는 것 — 형태 · 나무 새로 읽기 신호 · 시각 표기 · 기본 아이콘.
export interface DocNode {
  id: number; parentId: number | null; kind: "page" | "db"; title: string; icon: string; visibility: "team" | "private";
  sortOrder: number; updatedAt: string; updatedByName: string | null; createdById: number;
}

/** 나무(옆 목록)를 다시 읽게 하는 신호 — 제목 · 아이콘 · 새 페이지 · 휴지통 뒤 */
export const DOCS_CHANGED = "docs:changed";
export const emitDocs = () => window.dispatchEvent(new Event(DOCS_CHANGED));

export const pageName = (n: { title: string; kind: string }) => n.title.trim() || (n.kind === "db" ? "제목 없는 표" : "제목 없음");
export const pageIcon = (n: { icon: string; kind: string }) => n.icon || (n.kind === "db" ? "▦" : "📄");

/** DB 시각(UTC 글자) → 「방금 · n분 전 · 12.15 14:05」 */
export function when(pg: string, now = Date.now()): string {
  const t = Date.parse(pg.replace(" ", "T").replace(/([+-]\d\d)$/, "$1:00"));
  if (!Number.isFinite(t)) return "";
  const s = (now - t) / 1000;
  if (s < 60) return "방금";
  if (s < 3600) return `${Math.floor(s / 60)}분 전`;
  if (s < 86400) return `${Math.floor(s / 3600)}시간 전`;
  const k = new Date(t + 9 * 3600e3).toISOString();
  return `${k.slice(5, 7)}.${k.slice(8, 10)} ${k.slice(11, 16)}`;
}

export const ICONS = ["📄", "📝", "📌", "📋", "📊", "📈", "🗂️", "📁", "💡", "✅", "🎯", "🚀", "🧪", "🤖", "🛠️", "📦", "🎓", "🏫", "💬", "📅", "⭐", "🔥", "💰", "🧾"];
