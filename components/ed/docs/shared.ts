"use client";

// 문서 화면들이 같이 쓰는 것 — 형태 · 나무 새로 읽기 신호 · 시각 표기 · 기본 아이콘.
export interface DocNode {
  id: number; parentId: number | null; kind: "page" | "db"; title: string; icon: string; visibility: "team" | "private";
  sortOrder: number; updatedAt: string; updatedByName: string | null; createdById: number;
}

/** 나무(옆 목록)를 다시 읽게 하는 신호 — 제목 · 아이콘 · 새 페이지 · 휴지통 뒤 */
export const DOCS_CHANGED = "docs:changed";
export const emitDocs = () => window.dispatchEvent(new Event(DOCS_CHANGED));

export const pageName = (n: { title: string; kind: string }) => n.title.trim() || (n.kind === "db" ? "제목 없는 시트" : "제목 없음");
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

/** 템플릿 목록(화면용 — 본문은 서버가 lib/docs-templates.ts 에서 만든다) */
export const TPL_LIST = [
  { key: "survey", label: "설문조사 현황", icon: "📊", desc: "개요 · 응답 시트 · 주요 의견 · 다음 할 일" },
  { key: "event", label: "이벤트 기획", icon: "🎉", desc: "개요 · 목표 · 준비 일정 · 참여 현황 · 회고" },
  { key: "meeting", label: "회의록", icon: "📝", desc: "일시 · 참석자 · 안건 · 결정 · 할 일" },
  { key: "weekly", label: "주간 업무 기록", icon: "🗓️", desc: "이번 주 한 일 · 다음 주 할 일 · 이슈" },
];

/** 본문이 비었는가 — 빈 문단만 있거나 아무것도 없으면 */
export function isEmptyDoc(c: unknown): boolean {
  const d = c as { content?: { type: string; content?: unknown[] }[] } | null;
  if (!d || !Array.isArray(d.content) || d.content.length === 0) return true;
  return d.content.every((n) => n.type === "paragraph" && !(n.content && n.content.length));
}

// ── 내 브라우저에만 남기는 것: 즐겨찾기 · 넓게 보기 ──
const read = (k: string): number[] => { try { const v = JSON.parse(localStorage.getItem(k) ?? "[]"); return Array.isArray(v) ? v.map(Number) : []; } catch { return []; } };
const write = (k: string, v: number[]) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* 기억 못 해도 된다 */ } };
export const FAV_CHANGED = "docs:fav";
export const favs = () => read("docs:fav");
export function toggleFav(id: number): boolean {
  const xs = favs(); const on = !xs.includes(id);
  write("docs:fav", on ? [...xs, id] : xs.filter((x) => x !== id));
  window.dispatchEvent(new Event(FAV_CHANGED));
  return on;
}
export const wideOf = (id: number) => read("docs:wide").includes(id);
export const setWide = (id: number, on: boolean) => { const xs = read("docs:wide").filter((x) => x !== id); write("docs:wide", on ? [...xs, id] : xs); };
