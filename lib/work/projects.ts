// 프로젝트 워크스페이스 (MD-P-2026-005) — 진척 롤업 · 캔버스 · 목표 연동.
// 진척 계산은 lib/work/progress.ts 하나로 모았다 (MD-P-2026-024 §3). 여기서 새 공식을 만들지 않는다.
import { query } from "../core/db";
import {
  countableSql, goalSubtreeCte, goalLinkedInSql,
  type ProgressTask,
} from "./progress";

// MD-P-2026-030 §A3 — 여기 있던 세 함수를 없앴다.
//   projectProgressForGoal() · goalDirectTaskInput() · projectsForGoal()
// 셋 다 "프로젝트가 목표에 붙는다"는 두 번째 연결 경로를 위해서만 존재했다.
// 사라진 것은 **프로젝트를 목표 집계의 재료로 쓰는 경로**뿐이다.
// project.goal_id 컬럼은 지우지 않았다 (§A5). 읽지 않을 뿐이다.

/**
 * 목표 **서브트리**에 속한 집계 대상 업무 — 정의가 말하는 "그 목표에 속한 업무 전체".
 *
 *   "목표 진척은 그 목표(와 하위 목표)에 직접 연결된 업무 전체의 평균이다.
 *    업무만 목표에 붙는다. 프로젝트도 하위 목표도 계산 단위가 아니다."
 *
 * 연결 경로는 goal_task 하나뿐이다 (MD-P-2026-030 §A3).
 * 이 함수의 결과 건수는 `goalCountedSql()` 이 세는 수와 반드시 같아야 한다
 * (화면에 "업무 N건 기준"으로 나가는 그 분모다) — 그래서 둘 다 lib/work/progress.ts 의
 * 같은 조각(goalSubtreeCte · goalLinkedInSql)을 쓴다.
 */
export async function goalSubtreeTaskInput(goalId: number): Promise<ProgressTask[]> {
  return query<ProgressTask>(
    `${goalSubtreeCte("$1")}
     SELECT t.id, t.status, t.progress, t.resolution,
            (SELECT count(*)::int FROM task c WHERE c.parent_task_id = t.id AND ${countableSql("c")}) AS "childCounted",
            (SELECT count(*)::int FROM task c WHERE c.parent_task_id = t.id AND ${countableSql("c")}
                                                AND c.status = 'done'
                                                AND (c.resolution IS NULL OR c.resolution <> 'deferred')) AS "childDone"
       FROM task t
      WHERE t.parent_task_id IS NULL AND ${countableSql("t")}
        AND ${goalLinkedInSql("t", "SELECT id FROM sub")}`,
    [goalId]
  );
}

// ── 캔버스 ──
