// Claude 를 거친 쓰기의 울타리 (2026-10 — Claude 연결 · 앱 안 에이전트).
//
// ── 무엇을 막는가 ────────────────────────────────────────────────
// Claude 는 사람 말을 잘못 알아들을 수 있다. 그래서 Claude 를 거친 세션(`via: "claude"`)은
//   · 업무를 만들 때: **나에게 · 개인(나만 봄)** 으로만. 프로젝트 · 상위 업무 · 담당 지정은 무시
//   · 업무를 고칠 때: **내가 담당이거나 내가 만든 것**만, 그리고 제목 · 설명 · 상태 · 기한 · 시작일 · 진행률 · 카테고리만
//   · 지우기 · 되살리기 · 공개 범위 · 담당 · 목표 · 프로젝트 바꾸기는 못 한다 — 사람이 화면에서 한다
//   · 카테고리는 **있는(활성) 카테고리로만** 넣고 바꾼다 — 만들거나 지우지 않는다(MD-P-2026-079)
//   · 하루에 만들 수 있는 업무 수에 상한(DAILY_CREATE_CAP)
// 팀 공개로 올리는 것은 사람이 상세 드로어의 「공개」에서 직접 한다.
//
// 도구 코드(lib/ai/mcp.ts)도 같은 값을 보내지만, **API 가 마지막에 한 번 더 막는다** —
// 도구가 바뀌거나 새 도구가 생겨도 이 울타리는 그대로다.
import type { SessionUser } from "../core/types";
import { queryOne } from "../core/db";

export const DAILY_CREATE_CAP = 30;
// areaId — MD-P-2026-079. 프로젝트와 안 맞는 조합은 업무 API 의 areaProjectError 가 화면과 같은 문구로 막는다
const EDITABLE = new Set(["title", "description", "status", "dueDate", "startDate", "progress", "areaId"]);

export const viaClaude = (s: SessionUser) => s.via === "claude";

export class ClaudeGuardError extends Error { constructor(message: string, public status = 403) { super(message); } }

/** 보낸 카테고리 번호가 활성 카테고리인지 — Claude 쪽에서만 본다(사람 화면은 고르는 목록이 이미 활성만) */
async function mustBeActiveArea(v: unknown): Promise<void> {
  const id = Number(v);
  const ok = Number.isInteger(id) && id > 0
    && await queryOne<{ id: number }>(`SELECT id FROM area WHERE id = $1 AND is_active`, [id]);
  if (!ok) throw new ClaudeGuardError("없는 카테고리입니다. 카테고리 목록(list_areas)에서 이름을 확인하세요.", 400);
}

/** 만들기 — 받은 값을 「나 · 개인」으로 고쳐 쓴다. 하루 상한을 넘으면 던진다 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function guardCreate<T extends Record<string, any>>(s: SessionUser, payload: T): Promise<T> {
  if (!viaClaude(s)) return payload;
  const n = await queryOne<{ n: number }>(
    `SELECT count(*)::int AS n FROM activity_log
      WHERE user_id = $1 AND created_at >= date_trunc('day', now() AT TIME ZONE 'Asia/Seoul') AT TIME ZONE 'Asia/Seoul'
        AND message LIKE '%(Claude)이(가) 업무 생성%'`, [s.id]);
  if ((n?.n ?? 0) >= DAILY_CREATE_CAP) throw new ClaudeGuardError(`Claude 로 오늘 만들 수 있는 업무(${DAILY_CREATE_CAP}건)를 다 썼습니다. 화면에서 직접 만드세요.`, 429);
  // 카테고리는 골라 보낸 경우에만 — 안 보내면 업무 API 가 지금처럼 기본 소속 카테고리로 넣는다
  if (payload.areaId !== undefined && payload.areaId !== null && payload.areaId !== "") await mustBeActiveArea(payload.areaId);
  return {
    title: payload.title, description: payload.description, dueDate: payload.dueDate, startDate: payload.startDate,
    areaId: payload.areaId, status: payload.status === "doing" ? "doing" : "todo",
    assigneeId: s.id, visibility: "private", projectId: null, parentTaskId: null,
  } as unknown as T;
}

/** 고치기 — 내 업무인지, 고칠 수 있는 칸만 왔는지, 카테고리는 활성인지 */
export async function guardUpdate(s: SessionUser, task: { assignee_id: number | null; created_by: number | null }, payload: Record<string, unknown>): Promise<void> {
  if (!viaClaude(s)) return;
  if (task.assignee_id !== s.id && task.created_by !== s.id) throw new ClaudeGuardError("Claude 로는 내 업무만 고칠 수 있습니다.");
  const bad = Object.keys(payload).filter((k) => !EDITABLE.has(k));
  if (bad.length) throw new ClaudeGuardError(`Claude 로는 바꿀 수 없는 칸입니다: ${bad.join(", ")} — 앱 화면에서 바꾸세요.`);
  if ("areaId" in payload) await mustBeActiveArea(payload.areaId);
}

/** 카테고리 만들기 · 지우기 — Claude 로는 하지 않는다(오타 하나로 카테고리가 생긴다). 사람이 화면에서 */
export function guardAreaWrite(s: SessionUser): void {
  if (viaClaude(s)) throw new ClaudeGuardError("Claude 로는 카테고리를 만들거나 지울 수 없습니다. 앱 화면에서 하세요.");
}
