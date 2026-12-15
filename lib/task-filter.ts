// 전체 업무 화면의 거르기 — **화면과 CSV 내보내기가 같은 함수를 쓴다** (2026-12 점검).
//
// 예전에는 CSV 를 브라우저가 직접 만들었다(제목이 = + - @ 로 시작하면 엑셀이 수식으로 실행했다).
// 이제 CSV 는 서버(/api/tasks/csv?view=ed&…)가 만들고, 어떤 행을 내보낼지는 이 파일이 정한다.
// 화면도 같은 함수로 거른다 — 두 벌이면 「화면에 보이는 것」과 「파일」이 어긋난다.
//
// 주소 이름: f(칸) · who(담당) · area(카테고리) · due=none(기한 없음) · q(검색) · vis(공개 범위) · drop=1(중단 포함)
import { isOnTask, lookOf, type Look } from "./ed/core";

export type Lane = "over" | "doing" | "todo" | "done";
export const LANE_LOOKS: Record<Lane, Look[]> = { over: ["over"], doing: ["doing", "review"], todo: ["todo", "hold"], done: ["done"] };
export interface EdFilter { lane: "all" | Lane; who: number | null; area: number | null; noDue: boolean; q: string; vis: "all" | "team" | "private"; dropped: boolean }
export const EMPTY_FILTER: EdFilter = { lane: "all", who: null, area: null, noDue: false, q: "", vis: "all", dropped: false };
/** 저장 · 공유하는 주소 이름 — 이 밖의 것(task= 등)은 조건이 아니다 */
export const FILTER_KEYS = ["f", "who", "area", "due", "q", "vis", "drop"] as const;

interface Getter { get(k: string): string | null }
const pos = (v: string | null) => { const n = Number(v); return Number.isInteger(n) && n > 0 ? n : null; };

export function parseEdFilter(sp: Getter): EdFilter {
  const f = sp.get("f"), vis = sp.get("vis");
  return {
    lane: f === "over" || f === "doing" || f === "todo" || f === "done" ? f : "all",
    who: pos(sp.get("who")), area: pos(sp.get("area")), noDue: sp.get("due") === "none",
    q: (sp.get("q") ?? "").slice(0, 100), vis: vis === "team" || vis === "private" ? vis : "all", dropped: sp.get("drop") === "1",
  };
}
/** 조건 → 주소 이름 · 값(기본값은 적지 않는다) */
export function edFilterEntries(f: EdFilter): [string, string][] {
  const out: [string, string][] = [];
  if (f.lane !== "all") out.push(["f", f.lane]);
  if (f.who) out.push(["who", String(f.who)]);
  if (f.area) out.push(["area", String(f.area)]);
  if (f.noDue) out.push(["due", "none"]);
  if (f.q.trim()) out.push(["q", f.q.trim()]);
  if (f.vis !== "all") out.push(["vis", f.vis]);
  if (f.dropped) out.push(["drop", "1"]);
  return out;
}

export interface FilterRow {
  parentTaskId: number | null; status: string; dueDate: string | null; assigneeId: number | null; memberIds?: number[];
  areaId: number; visibility: string; title: string; description?: string | null; assigneeName?: string | null; areaName: string;
}
/** 이 업무가 어느 칸인가 — 중단은 끝난 일이라 「완료」 칸 */
export const laneOf = (t: { status: string; dueDate: string | null }, today: string): Lane => {
  const look: Look = t.status === "dropped" ? "done" : lookOf(t, today);
  return look === "over" ? "over" : look === "doing" || look === "review" ? "doing" : look === "done" ? "done" : "todo";
};
/** 칸(lane)을 뺀 조건에 맞는가 — 칸은 화면이 흐리게 · 숨기기로 쓴다 */
export function matchEdFilter(t: FilterRow, f: EdFilter): boolean {
  const words = f.q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return t.parentTaskId === null
    && ["todo", "doing", "review", "hold", "done", ...(f.dropped ? ["dropped"] : [])].includes(t.status)
    && (!f.who || isOnTask(t, f.who)) && (!f.area || t.areaId === f.area) && (!f.noDue || (!t.dueDate && t.status !== "done"))
    && (f.vis === "all" || t.visibility === f.vis)
    // 검색 — 제목 · 설명 · 담당 · 카테고리에 낱말이 모두 들어 있으면
    && words.every((w) => `${t.title} ${t.description ?? ""} ${t.assigneeName ?? ""} ${t.areaName}`.toLowerCase().includes(w));
}
