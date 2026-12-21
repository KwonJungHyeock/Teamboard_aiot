// 업무를 고칠 수 있는 사람 (2026-10 QA 1) — 담당 · 함께하는 사람(0048) · 만든 사람 · 팀장(관리자 권한 포함).
//
// 예전에는 「팀 공개 업무는 팀원 누구나 고친다」(SPEC 6장)였다. 운영해 보니 남의 업무가 내 이름으로
// 바뀌고 LIVE 에 남았다. 이제 그 밖의 사람은 **읽기만** 하고, 고칠 것은 「수정 요청」으로 알린다.
// 하위 업무(체크리스트 항목)는 상위의 담당 · 만든 사람도 고친다 — 상위 주인이 항목을 체크하고 정리한다.
//
// 진척 편집자(설정 › 진척 편집자)는 따로다 — 진행률 한 칸만, lib/work/progress-permission.ts 가 판단한다.
import { queryOne } from "../core/db";
import { hasLead } from "../core/types";
import type { SessionUser } from "../core/types";

export const EDIT_DENIED = "담당자 · 만든 사람 · 팀장만 고칠 수 있습니다. 「수정 요청」으로 담당자에게 알려 주세요.";

export interface TaskOwners { id?: number; assignee_id: number | null; created_by: number | null; parent_task_id: number | null }

/** 이 업무에 「함께하는 사람」으로 들어 있는가 */
export async function isTaskMember(taskId: number, actorId: number): Promise<boolean> {
  return !!(await queryOne(`SELECT 1 FROM task_member WHERE task_id = $1 AND actor_id = $2 AND is_active`, [taskId, actorId]));
}

export const isLeadUser = (s: Pick<SessionUser, "role" | "adminGrant">) => hasLead(s.role) || s.adminGrant === true;

export async function canEditTask(s: SessionUser, t: TaskOwners): Promise<boolean> {
  if (isLeadUser(s)) return true;
  if (t.assignee_id === s.id || t.created_by === s.id) return true;
  if (t.id && await isTaskMember(t.id, s.id)) return true;
  if (!t.parent_task_id) return false;
  const p = await queryOne<{ assignee_id: number | null; created_by: number | null }>(
    `SELECT assignee_id, created_by FROM task WHERE id = $1`, [t.parent_task_id]);
  return !!p && (p.assignee_id === s.id || p.created_by === s.id || await isTaskMember(t.parent_task_id, s.id));
}

/** 사람 번호로 팀장(관리자 권한 포함)인지 — 세션이 없는 자리(파일 읽기 권한 등)에서 쓴다 */
export async function isLeadActorId(actorId: number): Promise<boolean> {
  const a = await queryOne<{ role: string; admin_grant: boolean | null }>(`SELECT role, admin_grant FROM account WHERE actor_id = $1`, [actorId]);
  return !!a && (hasLead(a.role as Parameters<typeof hasLead>[0]) || a.admin_grant === true);
}
