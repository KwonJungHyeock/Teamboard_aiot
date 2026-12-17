// 업무 화면 공용 — 뷰(렌즈) 타입·상태 메타·색·D-day. 시트/보드/캘린더/타임라인이 공유.

export interface TaskItem {
  id: number;
  title: string;
  description: string;
  status: string;
  priority: string;
  origin: string;
  projectId: number | null;
  projectName: string | null;
  colorKey: string | null;
  assigneeId: number | null;
  assigneeName: string | null;
  areaId: number;
  areaName: string;
  workType: string;
  /** MD-P-2026-025 §B2 — 개인 업무 칩 표시용 */
  visibility?: "team" | "private";
  startDate: string | null;
  dueDate: string | null;
  goalIds: number[];
  progress: number;
  createdByName: string | null;
  blocked: boolean;
  blockedReason: string | null;
  /** 완료 시각 — 완료 업무는 D+ 대신 이 날짜를 보여준다 (MD-P-2026-018 §E) */
  completedAt?: string | null;
  createdAt?: string | null;
  /** §A3 계층 (MD-P-2026-028) — 목록이 접기/펼치기를 그릴 재료 */
  parentTaskId?: number | null;
  childCount?: number;
  /**
   * **집계 대상** 하위 수 — 취소·중복 하위는 빠진다 (MD-P-2026-036 §B).
   * 진척이 하위로 계산되는지는 이 값이 정한다. `childCount`(전체)와 다를 수 있다.
   */
  childCounted?: number;
  /** §C — "직접 정한 순서" */
  sortOrder?: number;
  /** §B3 — 차단 원인 업무 */
  blockedBy?: number | null;
}

export type TaskLens = "sheet" | "board" | "calendar" | "timeline";
export type BoardGroup = "status" | "area" | "assignee";

export const STATUS_META: Record<string, { label: string; tone: string }> = {
  todo: { label: "대기", tone: "todo" },
  doing: { label: "진행", tone: "doing" },
  review: { label: "리뷰", tone: "review" },
  done: { label: "완료", tone: "done" },
  proposed: { label: "제안", tone: "prop" },
  dropped: { label: "중단", tone: "drop" },
};

/**
 * 기한 급함 등급 — **여기 하나만 쓴다** (MD-P-2026-031 H-2).
 *
 * 화면마다 `/^D-[0-2]$/` 같은 정규식을 따로 쓰고 있었다. 그러면 "이번 주"의 뜻이
 * 화면마다 달라지고, 지연이 어디선 빨갛고 어디선 회색이 된다. 진척 계산기가
 * 아홉 갈래로 갈렸던 것과 같은 경로다.
 *
 * `D+N` 지연 · `D-DAY ~ D-7` 임박 · 그 외 보통. 문자열만 있어도 판정한다 —
 * 홈처럼 서버가 만든 라벨만 들고 있는 화면이 있기 때문이다.
 */
export type DueUrgency = "late" | "soon" | "normal";

