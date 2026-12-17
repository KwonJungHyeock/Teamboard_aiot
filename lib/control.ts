
import { type GoalStatus } from "./progress";

/** 진행 · 검토인데 이만큼 손이 안 닿았으면 「소식 없음」 */
export const QUIET_DAYS = 3;
/** 이번 주(일요일까지) 마감이 이만큼이면 「몰림」 */
export const HEAVY_WEEK = 3;
/** 안 끝난 일이 이만큼이면 「몰림」 */
export const HEAVY_OPEN = 6;
/** 이 안에 활동이 있으면 「작업 중」 — 사람 고리가 돌고 타일 테두리가 숨쉰다 */
export const LIVE_MINUTES = 30;

export interface ControlGoal {
  id: number; title: string; level: "year" | "quarter" | "month";
  periodStart: string; periodEnd: string;
  progress: number | null; elapsed: number; status: GoalStatus | null;
}
export interface ControlPerson {
  id: number; name: string; role: string | null;
  nowTitle: string | null; nowId: number | null;
  open: number; late: number; quiet: number; week: number;
  heavy: boolean; lastSeen: string | null;
  /** `LIVE_MINUTES` 안에 활동이 있었나 */
  working: boolean;
  /** 지금 회의실에 들어와 있으면 그 회의 (0038 · `inMeetingNow`) */
  meeting: { id: number; title: string } | null;
  /** 오늘 적은 한 줄 · 고른 상태 (0039 · `todayNotes`) */
  daily: { line: string | null; state: "focus" | "out" | "off" | null } | null;
}
export interface ControlSignal {
  kind: "late" | "quiet" | "heavy";
  taskId: number | null; title: string; who: string | null; days: number;
}
/** 안내판 · 타일이 함께 쓰는 상태 낱말 다섯 */
export type BoardState = "ok" | "warn" | "late" | "review" | "done";
export interface BoardRow {
  id: number; title: string; who: string | null; due: string; state: BoardState; progress: number;
}
export interface WallTile {
  id: number; title: string; who: string | null; due: string | null; state: BoardState; live: boolean; progress: number;
}
export interface WallGroup { id: number; title: string; progress: number | null; tiles: WallTile[]; more: number }
export interface FeedItem { at: string; kind: "done" | "new" | "touch"; title: string; who: string | null; taskId: number }
export interface ControlData {
  today: string;
  kpi: { doing: number; doneToday: number; late: number; quiet: number; open: number };
  flow: { day: string; done: number; made: number }[];
  goals: ControlGoal[];
  people: ControlPerson[];
  signals: ControlSignal[];
  board: BoardRow[];
  /** 2주 넘게 밀린 안 끝난 업무 수 — 안내판에는 줄 대신 이 수만 */
  oldLate: number;
  wall: WallGroup[];
  /** 지금 기간 분기 목표에 안 걸린 안 끝난 업무 수 */
  loose: number;
  feed: FeedItem[];
}

