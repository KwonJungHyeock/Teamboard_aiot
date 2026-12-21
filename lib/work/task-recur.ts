// 반복 업무 (0057, 2026-12 점검) — 매주 · 매월 되풀이하는 일.
//
// ── 규칙 ──────────────────────────────────────────────────────────
//   · 최상위 업무에만 둔다(체크리스트 항목은 반복하지 않는다 — 상위 회차를 따라 새로 만들어진다).
//   · 반복 업무를 **완료하면** 서버가 다음 회차를 하나 만든다. 화면 · Claude · 일괄 처리 어디서 끝내도 같은 길(PATCH)이다.
//   · 같은 회차에서 다음 회차는 **하나만** — `recur_from` 유일 인덱스가 막는다.
//     두 사람이 동시에 끝내도 하나다(ON CONFLICT DO NOTHING). 완료를 되돌리면 손대지 않은 다음 회차는 거두고
//     (withdrawNextOccurrence) 다시 완료할 때 새로 만든다 — 되돌렸는데 다음 회차가 남는 일이 없게.
//   · 다음 기한 = 이번 기한 + 7일(매주) · + 1달(매월, 말일은 그 달 말일로). 늦게 끝냈으면 오늘 이후가 될 때까지 민다.
//     기한이 없던 업무는 오늘을 기준으로 한다. 시작일이 있었으면 기한과의 간격을 그대로 둔다.
//   · 담당 · 함께하는 사람 · 카테고리 · 우선순위 · 공개 범위 · 설명 · 목표 · 체크리스트(항목 이름)를 그대로 옮긴다.
//     만든 사람(created_by)도 그대로다 — 개인(나만) 업무는 만든 사람만 보므로 바꾸면 주인이 못 본다.
import { query, queryOne } from "../core/db";
import { kstToday } from "../core/time";
import { logActivity } from "../activity";
import { recomputeGoalChain } from "../goals";

export const RECURS = ["weekly", "monthly"] as const;
export type Recur = (typeof RECURS)[number];
export const isRecur = (v: unknown): v is Recur => typeof v === "string" && (RECURS as readonly string[]).includes(v);
export const RECUR_LABEL: Record<Recur, string> = { weekly: "매주", monthly: "매월" };

const addDays = (iso: string, n: number) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const diff = (a: string, b: string) => Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86400000);
/** 한 달 뒤 같은 날 — 그 달에 그 날이 없으면 말일 */
function addMonth(iso: string, anchorDay: number): string {
  const y = Number(iso.slice(0, 4)), m = Number(iso.slice(5, 7)); // 1~12
  const ny = m === 12 ? y + 1 : y, nm = m === 12 ? 1 : m + 1;
  const last = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
  return `${ny}-${String(nm).padStart(2, "0")}-${String(Math.min(anchorDay, last)).padStart(2, "0")}`;
}

/** 다음 회차 기한 — 오늘 이후(오늘 포함)가 될 때까지 민다. 순수 함수 */
export function nextDue(base: string | null, recur: Recur, today: string): string {
  let d = base ?? today;
  const anchor = Number(d.slice(8, 10));
  for (let i = 0; i < 1000; i++) {
    d = recur === "weekly" ? addDays(d, 7) : addMonth(d, anchor);
    if (d >= today) return d;
  }
  return d;
}

/**
 * 끝낸 반복 업무의 다음 회차를 만든다. 이미 있으면(또는 반복이 아니면) null.
 * 업무 API 의 완료 처리(상태 → done)가 저장을 마친 **뒤에** 부른다.
 */
export async function spawnNextOccurrence(taskId: number, actor: { id: number; name: string }): Promise<{ id: number; dueDate: string } | null> {
  const t = await queryOne<{
    id: number; title: string; recur: string | null; parent_task_id: number | null; is_active: boolean; status: string;
    due_date: string | null; start_date: string | null; visibility: string;
  }>(`SELECT id, title, recur, parent_task_id, is_active, status, due_date::text, start_date::text, visibility FROM task WHERE id = $1`, [taskId]);
  if (!t || !t.is_active || t.status !== "done" || t.parent_task_id !== null || !isRecur(t.recur)) return null;

  const today = kstToday();
  const due = nextDue(t.due_date, t.recur, today);
  const start = t.start_date && t.due_date ? addDays(due, -Math.max(0, diff(t.due_date, t.start_date))) : null;

  const row = await queryOne<{ id: number }>(
    `INSERT INTO task (project_id, area_id, work_type, title, description, status, assignee_id, start_date, due_date, priority, origin,
                       created_by, visibility, goal_source, parent_task_id, sort_order, recur, recur_from)
     SELECT o.project_id, o.area_id, o.work_type, o.title, o.description, 'todo', o.assignee_id, $2::date, $3::date, o.priority, 'human',
            o.created_by, o.visibility, o.goal_source, NULL,
            COALESCE((SELECT max(s.sort_order) + 1 FROM task s WHERE s.is_active AND s.parent_task_id IS NULL), 1),
            o.recur, o.id
       FROM task o WHERE o.id = $1
     ON CONFLICT (recur_from) WHERE recur_from IS NOT NULL DO NOTHING
     RETURNING id`,
    [taskId, start, due]
  );
  if (!row) return null;
  const nid = row.id;

  // 함께하는 사람 · 체크리스트 — 이번 회차에 있던 그대로. 목표는 다음 기한까지 이어지는 것만(분기가 끝난 목표는 놓는다 → 「정리 필요함」에 뜬다)
  await query(
    `INSERT INTO task_member (task_id, actor_id, added_by)
     SELECT $2, tm.actor_id, tm.added_by FROM task_member tm WHERE tm.task_id = $1 AND tm.is_active
     ON CONFLICT (task_id, actor_id) DO NOTHING`, [taskId, nid]);
  const goals = await query<{ goal_id: number }>(
    `INSERT INTO goal_task (goal_id, task_id)
     SELECT gt.goal_id, $2 FROM goal_task gt JOIN goal g ON g.id = gt.goal_id AND g.is_active
      WHERE gt.task_id = $1 AND g.period_end >= $3::date
     ON CONFLICT DO NOTHING RETURNING goal_id`, [taskId, nid, due]);
  await query(
    `INSERT INTO task (project_id, area_id, work_type, title, description, status, assignee_id, due_date, priority, origin,
                       created_by, visibility, goal_source, parent_task_id, sort_order)
     SELECT c.project_id, c.area_id, c.work_type, c.title, '', 'todo', c.assignee_id, NULL, c.priority, 'human',
            c.created_by, c.visibility, c.goal_source, $2, c.sort_order
       FROM task c WHERE c.parent_task_id = $1 AND c.is_active AND c.status <> 'dropped'
      ORDER BY c.id`, [taskId, nid]);
  for (const g of goals) await recomputeGoalChain(g.goal_id);

  await logActivity({
    userId: actor.id, taskId: nid, level: "success",
    message: t.visibility === "private"
      ? `${actor.name}이(가) 개인 반복 업무를 완료해 다음 회차 생성`
      : `${actor.name}이(가) 반복 업무를 완료해 다음 회차 생성 (${due.slice(5).replace("-", ".")}) — "${t.title}"`,
  });
  return { id: nid, dueDate: due };
}

/**
 * 반복 업무의 완료를 되돌렸을 때 — 그 완료로 막 만든 다음 회차를 거둔다(2026-12-21).
 * 손대지 않은 회차만(아직 시작 전 · 만든 뒤 고친 적 없음). 소프트 삭제하고 recur_from 을 비워
 * 다시 완료하면 다음 회차가 새로 생기게 한다. 손댄 회차는 그대로 둔다(사람이 쓰기 시작한 것).
 */
export async function withdrawNextOccurrence(taskId: number, actor: { id: number; name: string }): Promise<number | null> {
  const n = await queryOne<{ id: number }>(
    `SELECT id FROM task
      WHERE recur_from = $1 AND is_active AND status = 'todo'
        AND updated_at <= created_at + interval '2 seconds'`, [taskId]);
  if (!n) return null;
  await query(
    `UPDATE task SET is_active = false, recur_from = NULL, updated_at = now()
      WHERE id = $1 OR parent_task_id = $1`, [n.id]);
  const goals = await query<{ goal_id: number }>(`SELECT goal_id FROM goal_task WHERE task_id = $1`, [n.id]);
  for (const g of goals) await recomputeGoalChain(g.goal_id);
  await logActivity({ userId: actor.id, taskId: n.id, message: `${actor.name}이(가) 반복 업무 완료를 되돌려 다음 회차를 거둠` });
  return n.id;
}
