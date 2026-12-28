// 업무 수정 (Phase 5) — 속성 수정 · 상태 전이 · 인박스 승인/기각 · 목표 연결(다중, 선택).
// 삭제는 소프트만: isActive=false. 하드 삭제 핸들러는 의도적으로 없다 (검수 포인트 4).
import { NextResponse } from "next/server";
import { markGoalManual, markGoalNone, clearGoalNone, goalLinkInfo } from "@/lib/goals/inherit";
import { checkParent, rejectGoalLinkIfChild, childrenOf } from "@/lib/work/subtask";
import { RESOLUTIONS, RESOLUTION_LABEL, type Resolution, countableSql, doneSql, taskProgress } from "@/lib/work/progress";
import { canEditProgress } from "@/lib/work/progress-permission";
import { getProgressEditorId } from "@/lib/insight/config";
import { requireSession } from "@/lib/core/auth";
import { guardUpdate } from "@/lib/ai/claude-guard";
import { query, queryOne } from "@/lib/core/db";
import { logActivity } from "@/lib/activity";
import { recomputeGoalChain, recomputeGoalsForTask } from "@/lib/goals";
import { jsonError } from "@/lib/core/api";
import { notify } from "@/lib/activity/notify";
import { notify as pushNotify } from "@/lib/activity/push";
import { visibleTaskSql, isVisibility } from "@/lib/core/visibility";
import { areaProjectError } from "@/lib/work/area-project-server";
import { hasLead } from "@/lib/core/types";
import { canEditTask, EDIT_DENIED, isLeadUser } from "@/lib/work/task-permission";
import { logsOfTask } from "@/lib/report/worklog";
import { notifyRequestDone } from "@/lib/work/task-request";
import { isRecur, RECUR_LABEL, spawnNextOccurrence, withdrawNextOccurrence } from "@/lib/work/task-recur";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const STATUSES = ["proposed", "todo", "doing", "review", "hold", "done", "dropped"] as const;
const PRIORITIES = ["urgent", "high", "mid", "low"] as const;

export async function PUT(request: Request, { params }: { params: { id: string } }) {
  try {
    const session = await requireSession(); // Task는 member 전권 (SPEC 6장)
    const taskId = Number(params.id);
    const payload = await request.json();

    // 복구(isActive=true)를 처리하려면 비활성 행도 읽어야 한다 — is_active 는 아래에서 따로 본다.
    const task = await queryOne<{
      id: number; title: string; status: string; assignee_id: number | null;
      start_date: string | null; due_date: string | null; progress: number; blocked: boolean;
      is_active: boolean; project_id: number | null; created_by: number; visibility: string;
      parent_task_id: number | null; area_id: number;
    }>(
      `SELECT id, title, status, assignee_id, start_date::text, due_date::text, progress, blocked, is_active,
              project_id, created_by, visibility, parent_task_id, area_id
         FROM task t WHERE id = $1 AND ${visibleTaskSql("$2")}`,
      [taskId, session.id]
    );
    // 안 보이는 업무는 고칠 수도 없다. 여기서도 404 — 403 은 존재를 알린다 (§A3 ⑨).
    if (!task) return NextResponse.json({ error: "업무를 찾을 수 없습니다." }, { status: 404 });
    // Claude 를 거친 요청은 내 업무의 몇 칸만 (lib/ai/claude-guard.ts) — 지우기 · 되살리기 · 공개 범위도 여기서 막힌다
    await guardUpdate(session, task, payload);
    // 담당 · 만든 사람 · 팀장만 고친다(QA 1). 진행률 한 칸만 오는 요청은 진척 편집자 규칙이 아래에서 따로 본다
    const onlyProgress = Object.keys(payload).every((k) => k === "progress");
    if (!onlyProgress && !(await canEditTask(session, task))) {
      return NextResponse.json({ error: EDIT_DENIED }, { status: 403 });
    }

    // 복구 — 삭제의 역방향. 진척 재계산도 같이 되돌아가야 한다 (MD-P-2026-024 지시 2).
    if (payload.isActive === true) {
      if (task.is_active) return NextResponse.json({ ok: true });
      await query("UPDATE task SET is_active = true, updated_at = now() WHERE id = $1", [taskId]);
      await recomputeGoalsForTask(taskId);
      await logActivity({
        userId: session.id,
        message: `${session.name}이(가) 업무 복구 — "${task.title}"`,
        taskId,
      });
      return NextResponse.json({ ok: true });
    }
    if (!task.is_active) return NextResponse.json({ error: "업무를 찾을 수 없습니다." }, { status: 404 });

    // 소프트 삭제
    if (payload.isActive === false) {
      // 하위 업무가 있는 상위 업무는 삭제 금지 (§2) — 하위를 먼저 처리하게 한다.
      // 하드 삭제는 DB 트리거가 막지만, 이 앱의 삭제는 소프트 삭제라 여기서도 막아야 한다.
      const child = await queryOne<{ n: string }>(
        `SELECT count(*)::text AS n FROM task WHERE parent_task_id = $1 AND is_active = true`,
        [taskId]
      );
      if (Number(child?.n ?? 0) > 0) {
        return NextResponse.json(
          { error: `하위 업무 ${child!.n}건이 있어 삭제할 수 없습니다. 하위 업무를 먼저 처리하세요.` },
          { status: 409 }
        );
      }
      await query("UPDATE task SET is_active = false, updated_at = now() WHERE id = $1", [taskId]);
      // 삭제하면 분모가 줄어든다 — 연결 목표를 다시 계산해야 한다.
      // (예전에는 여기서 그냥 반환해서 목표 진척이 옛값에 머물렀다. MD-P-2026-024 지시 2)
      await recomputeGoalsForTask(taskId);
      await logActivity({
        userId: session.id,
        message: `${session.name}이(가) 업무 삭제 — "${task.title}"`,
        level: "warn",
        taskId,
      });
      return NextResponse.json({ ok: true });
    }

    // goalSource 전환에서 끊긴 목표 — 아래 재계산 집합에 합류시킨다
    const affectedGoalsPre = new Set<number>();
    // 같은 컬럼을 두 번 지정하면 Postgres 가 통째로 거부한다
    // ("multiple assignments to same column"). §A4 상속이 project_id·area_id·visibility 를
    // 덮어쓰므로 실제로 부딪힌다 — 배열이 아니라 Map 으로 둬서 **나중 값이 이기게** 한다.
    // 상속을 뒤에 두는 이유가 이것이다: 사용자가 보낸 값보다 상위에서 물려받은 값이 이겨야 한다.
    const setMap = new Map<string, unknown>();
    const set = (column: string, value: unknown) => { setMap.set(column, value); };

    if (typeof payload.title === "string" && payload.title.trim()) {
      set("title", payload.title.trim().slice(0, 200));
    }
    if (typeof payload.description === "string") set("description", payload.description.slice(0, 4000));
    if ((PRIORITIES as readonly string[]).includes(payload.priority)) set("priority", payload.priority);
    // 프로젝트는 화면에서 사라졌다(고를 곳이 없다). 예전 업무에 남은 프로젝트가 카테고리 바꾸기 ·
    // 「나만」으로 바꾸기를 막지 않게, 그때는 조용히 뗀다(2026-12-17). 업무 자체는 그대로다.
    if (payload.projectId === undefined && task.project_id !== null && !task.parent_task_id) {
      const areaMoves = !!payload.areaId && Number(payload.areaId) !== task.area_id;
      const goesPrivate = payload.visibility === "private" && task.visibility !== "private";
      if (areaMoves || goesPrivate) payload.projectId = null;
    }
    if (payload.projectId !== undefined) set("project_id", payload.projectId ? Number(payload.projectId) : null);
    // 활동 로그(파트 5) — 의미 있는 변경(담당·진행률·목표·상태)만 기록.
    const extraLogs: string[] = [];
    /** 데스크톱 알림(0041) — 저장이 끝난 **뒤에** 보낸다. 중간에 막히면 안 간다 */
    let pushTo: number | null = null;
    if (payload.assigneeId !== undefined) {
      const newAssignee = payload.assigneeId ? Number(payload.assigneeId) : null;
      set("assignee_id", newAssignee);
      if (newAssignee !== task.assignee_id) {
        const ids = [task.assignee_id, newAssignee].filter((x): x is number => !!x);
        const names = ids.length
          ? await query<{ id: number; display_name: string }>(
              "SELECT id, display_name FROM actor WHERE id = ANY($1)", [ids]
            )
          : [];
        const nm = (id: number | null) => (id ? names.find((n) => n.id === id)?.display_name ?? `#${id}` : "미지정");
        extraLogs.push(`${session.name}이(가) 담당 변경 (${nm(task.assignee_id)} → ${nm(newAssignee)}) — "${task.title}"`);
        // 배정 알림 (MD-P-2026-007 §A "배정") — 기존 assign 타입을 그대로 쓴다.
        // 내가 나에게 배정한 경우는 createNotification이 걸러낸다.
        if (newAssignee) {
          await notify({
            userId: newAssignee, type: "assign", refType: "task", refId: taskId,
            snippet: `업무 배정 · ${task.title}`, actorId: session.id,
          });
        }
        if (newAssignee && newAssignee !== session.id) pushTo = newAssignee;
      }
    }
    const isDate = (v: unknown): v is string =>
      typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
    // 병합값 기준으로 시작일<=마감일 검증 (한쪽만 수정해도 정합성 유지)
    const nextStart =
      payload.startDate !== undefined ? (isDate(payload.startDate) ? payload.startDate : null) : task.start_date;
    const nextDue =
      payload.dueDate !== undefined ? (isDate(payload.dueDate) ? payload.dueDate : null) : task.due_date;
    if (nextStart && nextDue && nextStart > nextDue) {
      return NextResponse.json({ error: "시작일이 마감일보다 늦을 수 없습니다." }, { status: 400 });
    }
    if (payload.startDate !== undefined) set("start_date", isDate(payload.startDate) ? payload.startDate : null);
    if (payload.dueDate !== undefined) set("due_date", isDate(payload.dueDate) ? payload.dueDate : null);
    if (payload.areaId !== undefined && payload.areaId) {
      const nextArea = Number(payload.areaId);
      set("area_id", nextArea);
      // 카테고리 변경도 활동에 남긴다(MD-P-2026-079) — Claude 로 바꾸면 「○○ (Claude)이(가) …」로 갈린다.
      // 상위를 붙이는 요청이면 카테고리는 상위에서 물려받으므로(아래 §A4) 여기서는 적지 않는다
      const attaching = payload.parentTaskId !== undefined && payload.parentTaskId !== null && payload.parentTaskId !== 0;
      if (!attaching && nextArea !== task.area_id) {
        const names = await query<{ id: number; name: string }>(`SELECT id, name FROM area WHERE id = ANY($1)`, [[task.area_id, nextArea]]);
        const an = (id: number) => names.find((n) => n.id === id)?.name ?? `#${id}`;
        extraLogs.push(`${session.name}이(가) 카테고리 변경 — ${an(task.area_id)} → ${an(nextArea)}`);
      }
    }
    if (["team", "personal", "routine"].includes(payload.workType)) set("work_type", payload.workType);
    // 반복(0057) — 최상위 업무만. 끄면 NULL(이미 만든 회차는 그대로)
    if (payload.recur !== undefined) {
      const r = payload.recur === null || payload.recur === "" ? null : payload.recur;
      if (r !== null && !isRecur(r)) return NextResponse.json({ error: "반복 값이 올바르지 않습니다." }, { status: 400 });
      const willBeChild = payload.parentTaskId !== undefined ? !!payload.parentTaskId : !!task.parent_task_id;
      if (r !== null && willBeChild) return NextResponse.json({ error: "체크리스트 항목은 반복할 수 없습니다." }, { status: 400 });
      set("recur", r);
      extraLogs.push(r ? `${session.name}이(가) 반복 지정 (${RECUR_LABEL[r as keyof typeof RECUR_LABEL]}) — "${task.title}"` : `${session.name}이(가) 반복 해제 — "${task.title}"`);
    }

    // ── 공개 범위 (§A2·§B1) ────────────────────────────────────────
    // 같은 요청에서 projectId·assigneeId 가 함께 올 수 있으므로 **병합된 값**으로 판단한다.
    // 하나씩 보면 "프로젝트를 떼면서 개인으로 바꾸는" 정상 요청이 거부된다.
    const nextVisibility = isVisibility(payload.visibility) ? payload.visibility : task.visibility;
    const nextProjectId =
      payload.projectId !== undefined
        ? (payload.projectId ? Number(payload.projectId) : null)
        : task.project_id;
    const nextAssignee =
      payload.assigneeId !== undefined
        ? (payload.assigneeId ? Number(payload.assigneeId) : null)
        : task.assignee_id;

    if (nextVisibility === "private") {
      // 주인만 개인으로 만들 수 있다. 남의 팀 업무를 숨겨버리면 안 된다.
      if (task.created_by !== session.id) {
        return NextResponse.json(
          { error: "본인이 만든 업무만 개인으로 바꿀 수 있습니다." },
          { status: 403 }
        );
      }
      if (nextProjectId !== null) {
        return NextResponse.json(
          { error: "개인 업무는 프로젝트에 넣을 수 없습니다. 프로젝트를 먼저 비우세요." },
          { status: 400 }
        );
      }
      if (nextAssignee !== null && nextAssignee !== task.created_by) {
        return NextResponse.json(
          { error: "개인 업무는 다른 사람에게 배정할 수 없습니다." },
          { status: 400 }
        );
      }
    }
    // 하위 업무는 상위의 공개 범위를 따른다(QA 3). 개인으로 바꿀 때 남이 만들었거나 맡은 하위가 있으면
    // 그 사람의 항목이 사라지므로 막는다(개인 업무는 만든 사람만 본다).
    const visChanged = isVisibility(payload.visibility) && payload.visibility !== task.visibility && !task.parent_task_id;
    if (visChanged && payload.visibility === "private") {
      const others = await queryOne<{ n: number }>(
        `SELECT count(*)::int AS n FROM task WHERE parent_task_id = $1 AND is_active
            AND (created_by <> $2 OR (assignee_id IS NOT NULL AND assignee_id <> $2))`, [taskId, session.id]);
      if ((others?.n ?? 0) > 0) {
        return NextResponse.json({ error: "다른 사람이 만들거나 맡은 체크리스트 항목이 있어 「나만」으로 바꿀 수 없습니다." }, { status: 400 });
      }
    }
    if (isVisibility(payload.visibility) && payload.visibility !== task.visibility) {
      set("visibility", payload.visibility);
      extraLogs.push(
        `${session.name}이(가) 공개 범위 변경 (${task.visibility === "private" ? "개인" : "팀 공개"} → ` +
        `${payload.visibility === "private" ? "개인" : "팀 공개"}) — "${task.title}"`
      );
    }

    // ── 함께하는 사람 (0048) — 주담당 1명 + 여럿. 개인 업무 · 체크리스트 항목에는 두지 않는다 ──
    let nextMembers: number[] | null = null;
    if (payload.memberIds !== undefined) {
      if (!Array.isArray(payload.memberIds)) return NextResponse.json({ error: "함께하는 사람 목록이 올바르지 않습니다." }, { status: 400 });
      nextMembers = Array.from(new Set(payload.memberIds.map(Number).filter((n: number) => Number.isInteger(n) && n > 0 && n !== nextAssignee))) as number[];
      if (nextMembers.length > 10) return NextResponse.json({ error: "함께하는 사람은 10명까지입니다." }, { status: 400 });
      if (nextMembers.length && task.parent_task_id) return NextResponse.json({ error: "체크리스트 항목에는 함께하는 사람을 둘 수 없습니다." }, { status: 400 });
      if (nextMembers.length) {
        const ok = await query<{ id: number }>(`SELECT id FROM actor WHERE id = ANY($1) AND is_active`, [nextMembers]);
        if (ok.length !== nextMembers.length) return NextResponse.json({ error: "없는 구성원이 들어 있습니다." }, { status: 400 });
      }
    }
    if (nextVisibility === "private") {
      const has = nextMembers !== null ? nextMembers.length
        : (await queryOne<{ n: number }>(`SELECT count(*)::int AS n FROM task_member WHERE task_id = $1 AND is_active`, [taskId]))?.n ?? 0;
      if (has > 0) return NextResponse.json({ error: "함께하는 사람이 있는 업무는 「나만」으로 바꿀 수 없습니다. 함께하는 사람을 먼저 빼 주세요." }, { status: 400 });
    }

    /*
     * ── 영역·프로젝트 조합 (066 §E-44) ──────────────────────────────
     * 안 맞는 조합은 **400 이다.** 여기서 안 막으면 DB 트리거가 영문 예외를 던지고
     * 그건 500 이 된다. 판단과 문구는 만들기(POST)와 **같은 함수**에서 온다.
     *
     * 상위를 붙이는 요청은 건너뛴다 — 그때는 영역·프로젝트를 **상위에서
     * 물려받으므로**(§A2) 보낸 값이 무엇이든 조합이 어긋날 수 없다.
     */
    const settingParent = payload.parentTaskId !== undefined
      && payload.parentTaskId !== null && payload.parentTaskId !== 0;
    if (!settingParent) {
      const nextAreaId = payload.areaId !== undefined && payload.areaId
        ? Number(payload.areaId) : task.area_id;
      const apErr = await areaProjectError(nextAreaId, nextProjectId);
      if (apErr) return NextResponse.json({ error: apErr }, { status: 400 });
    }

    // ── §A4 승격·강등 ────────────────────────────────────────────────
    //
    //   상위를 비우면 최상위가 되고, 지정하면 하위가 된다.
    //   하위가 되면 프로젝트·영역·공개 범위를 **상위에서 물려받는다** (§A2) —
    //   생성 경로와 같은 함수(checkParent)를 쓴다. 두 경로가 각자 검사하면 갈라진다.
    //
    //   깊이 2단은 DB 트리거가 최종 방어선이지만 여기서 먼저 잡는다.
    //   트리거에 맡기면 사용자가 받는 것은 500 과 영문 예외 문구다.
    let parentChanged = false;
    const oldParentId = task.parent_task_id;
    let newParentId = oldParentId;
    if (payload.parentTaskId !== undefined) {
      newParentId = payload.parentTaskId === null || payload.parentTaskId === 0
        ? null : Number(payload.parentTaskId);
      if (newParentId !== oldParentId) {
        if (newParentId !== null) {
          const chk = await checkParent(newParentId, taskId);
          if (chk.error) return NextResponse.json({ error: chk.error }, { status: 400 });
          // 물려받는 값을 함께 쓴다. 순서가 중요하다 — 아래의 project/visibility 처리보다
          // 뒤에 있으면 사용자가 보낸 값이 이겨서 상속이 깨진다.
          set("project_id", chk.inherit!.projectId);
          set("area_id", chk.inherit!.areaId);
          set("visibility", chk.inherit!.visibility);
          // 하위 업무는 목표에 직접 붙을 수 없다 (§A2). 강등되면 기존 직접 연결을 끊는다.
          // 남겨 두면 goal_task 행은 있는데 진척에는 안 잡히는 유령 링크가 된다.
          const dropped = await query<{ goal_id: number }>(
            `DELETE FROM goal_task WHERE task_id = $1 RETURNING goal_id`, [taskId]
          );
          for (const d of dropped) affectedGoalsPre.add(d.goal_id);
          if (dropped.length > 0) {
            extraLogs.push(`${session.name}이(가) 하위 업무가 되면서 목표 연결 ${dropped.length}건 해제 — "${task.title}"`);
          }
        }
        set("parent_task_id", newParentId);
        parentChanged = true;
        extraLogs.push(
          newParentId === null
            ? `${session.name}이(가) 상위 업무 해제 — "${task.title}"`
            : `${session.name}이(가) 상위 업무 지정 (#${newParentId}) — "${task.title}"`
        );
      }
    }

    let statusLog = "";
    if (payload.status !== undefined) {
      if (!(STATUSES as readonly string[]).includes(payload.status)) {
        return NextResponse.json({ error: "상태 값이 올바르지 않습니다." }, { status: 400 });
      }
      // 인박스 승인·기각(proposed의 상태 전이)은 담당자 본인 또는 lead만 — drafts 승인 규칙과 동일
      if (task.status === "proposed" && payload.status !== "proposed") {
        const canJudge = hasLead(session.role) || task.assignee_id === session.id;
        if (!canJudge) {
          return NextResponse.json(
            { error: "제안 업무의 승인·기각은 담당자 본인 또는 팀장만 할 수 있습니다." },
            { status: 403 }
          );
        }
      }
      // 중단 전환은 사유 필수 — 진척률 분모에서 빠지므로 우회 방지 (SPEC v1.1 예정)
      let dropReason = "";
      if (payload.status === "dropped" && task.status !== "proposed") {
        dropReason = String(payload.dropReason ?? "").trim().slice(0, 500);
        if (!dropReason) {
          return NextResponse.json({ error: "중단 사유를 입력하세요." }, { status: 400 });
        }
        set("drop_reason", dropReason);
        set("dropped_at", new Date().toISOString());
      } else if (payload.status !== "dropped") {
        set("drop_reason", null);
        set("dropped_at", null);
      }
      set("status", payload.status);
      // 완료 시각은 상태 전이에서만 기록/해제
      if (payload.status === "done") {
        set("completed_at", new Date().toISOString());
        // 완료 사유 4지 (§6-2). 기본값 done. 취소·중복은 진척 분모에서 빠진다(§3 규칙 1).
        const r = String(payload.resolution ?? "done");
        if (!(RESOLUTIONS as readonly string[]).includes(r)) {
          return NextResponse.json({ error: "완료 사유가 올바르지 않습니다." }, { status: 400 });
        }
        set("resolution", r);
        if (r !== "done") extraLogs.push(`${session.name}이(가) 완료 사유 ${RESOLUTION_LABEL[r as Resolution]} — "${task.title}"`);
      } else {
        set("completed_at", null);
        set("resolution", null);   // 완료가 아니면 사유는 없다 (DB CHECK 와 같은 규칙)
      }
      if (task.status === "proposed" && payload.status === "todo") {
        statusLog = `${session.name}이(가) 에이전트 제안 업무 승인 — "${task.title}"`;
      } else if (task.status === "proposed" && payload.status === "dropped") {
        statusLog = `${session.name}이(가) 에이전트 제안 업무 기각 — "${task.title}"`;
      } else if (payload.status === "dropped") {
        statusLog = `${session.name}이(가) 업무 중단 — "${task.title}" (사유: ${dropReason})`;
      } else {
        statusLog = `${session.name}이(가) 업무 상태 변경 (${task.status} → ${payload.status}) — "${task.title}"`;
      }
    }

    // 진행률(파트 4) — 수동 0~100. 완료 전환 시 100으로 정합. 중복 set 방지 위해 단일 처리.
    //
    // ── 손으로 바꾸는 것은 **지정된 한 사람만** (MD-P-2026-033 §B) ──
    //
    // 판정은 `lib/work/progress-permission.ts` 하나가 한다. 화면도 같은 함수를 부른다 —
    // 두 벌이 되면 「화면은 되는데 저장은 403」이 되고 그게 제일 나쁜 모양이다.
    //
    // ⚠ `status === "done"` 으로 100 이 되는 것은 **막지 않는다.** 그건 손으로
    //    진척을 정하는 것이 아니라 상태 전이의 결과다. 여기서 막으면
    //    「완료 처리를 지정된 한 사람만 할 수 있다」가 되어 버린다 — 다른 규칙이다.
    let nextProgress: number | undefined;
    if (payload.progress !== undefined) {
      // **집계 대상** 하위 수를 센다 — 계산(`taskProgress`)이 보는 것과 같은 값이다.
      // 전체 수를 세면 하위가 전부 취소·중복인 업무를 「하위로 계산된다」며 막는데,
      // 그 업무는 실제로는 자기 값이 쓰인다 (MD-P-2026-036 §B).
      const childCount = Number(
        (await queryOne<{ n: string }>(
          `SELECT count(*)::int AS n FROM task WHERE parent_task_id = $1 AND ${countableSql("task")}`,
          [taskId]
        ))?.n ?? 0
      );
      // `status` 를 **일부러 안 넘긴다** (MD-P-2026-034 §C).
      // 넘기면 「완료된 업무의 진척을 못 바꾼다」는 새 규칙이 생긴다.
      // 완료 업무의 100 은 계산이 이기는 값이라 화면이 미리 말해 줄 뿐이고,
      // 서버 규칙은 이번에 바뀌지 않는다.
      const right = canEditProgress(session.id, await getProgressEditorId(), { childCount });
      if (!right.canEdit) {
        // 규칙(하위 자동 계산)은 400, 권한은 403 — 받는 쪽이 구분할 수 있어야 한다.
        return NextResponse.json(
          { error: right.message, reason: right.reason },
          { status: right.reason === "auto-from-children" ? 400 : 403 }
        );
      }
      const p = Math.round(Number(payload.progress));
      if (!Number.isNaN(p)) nextProgress = Math.max(0, Math.min(100, p));
    }
    // 완료로 바꿀 때 진행률 칸을 100 으로 덮어쓰지 않는다(2026-12-21). 완료 업무는 계산(lib/work/progress.ts)이
    // 이미 100 으로 센다. 덮어쓰면 「되돌리기」(상태만 보냄) 뒤 「진행 중 · 100%」가 남아 목표 · 프로젝트 진척이 부풀었다.
    if (nextProgress !== undefined && nextProgress !== task.progress) {
      set("progress", nextProgress);
      extraLogs.push(`${session.name}이(가) 진행률 변경 (${task.progress}% → ${nextProgress}%) — "${task.title}"`);
    }

    // 완료 사유만 바꾸는 경우 (상태는 그대로) — 완료 상태에서만 허용한다 (§6-2).
    if (payload.resolution !== undefined && payload.status === undefined) {
      const r = payload.resolution === null ? null : String(payload.resolution);
      if (r !== null && !(RESOLUTIONS as readonly string[]).includes(r)) {
        return NextResponse.json({ error: "완료 사유가 올바르지 않습니다." }, { status: 400 });
      }
      if (r !== null && task.status !== "done") {
        return NextResponse.json({ error: "완료 사유는 완료된 업무에만 지정할 수 있습니다." }, { status: 400 });
      }
      set("resolution", r);
      if (r) extraLogs.push(`${session.name}이(가) 완료 사유 변경 → ${RESOLUTION_LABEL[r as Resolution]} — "${task.title}"`);
    }

    // ── §B1 차단 업무 지정·해제 ──────────────────────────────────────
    //
    // 순환은 DB 트리거(trg_task_block_cycle)가 최종 방어선이다. 다만 트리거 예외를
    // 그대로 흘리면 사용자는 500 과 영문 스택을 본다. 여기서 먼저 걸어 **사유를 사람 말로** 준다.
    // 트리거는 그대로 둔다 — 여기를 우회하는 경로가 생겨도 데이터는 지켜져야 한다.
    let blockChanged = false;
    if (payload.blockedByTaskId !== undefined) {
      const bid = payload.blockedByTaskId === null || payload.blockedByTaskId === 0
        ? null : Number(payload.blockedByTaskId);
      if (bid !== null && !Number.isInteger(bid)) {
        return NextResponse.json({ error: "차단 업무 지정이 올바르지 않습니다." }, { status: 400 });
      }
      if (bid === taskId) {
        return NextResponse.json(
          { error: "자기 자신을 차단 업무로 지정할 수 없습니다." }, { status: 409 });
      }
      if (bid !== null) {
        const cyc = await queryOne<{ id: number; title: string }>(
          `WITH RECURSIVE chain AS (
             SELECT id, title, blocked_by, 1 AS hops FROM task WHERE id = $1
             UNION ALL
             SELECT t.id, t.title, t.blocked_by, chain.hops + 1
               FROM task t JOIN chain ON t.id = chain.blocked_by
              WHERE chain.hops < 50
           )
           SELECT id, title FROM chain WHERE id = $2 LIMIT 1`,
          [bid, taskId]
        );
        if (cyc) {
          return NextResponse.json({
            error: `차단 관계가 순환합니다 — "${task.title}"이(가) 이미 그 업무를 (건너서) 막고 있습니다.`,
          }, { status: 409 });
        }
        const target = await queryOne<{ id: number; title: string }>(
          `SELECT t.id, t.title FROM task t
            WHERE t.id = $1 AND t.is_active = true AND ${visibleTaskSql("$2")}`,
          [bid, session.id]
        );
        if (!target) return NextResponse.json({ error: "차단 업무를 찾을 수 없습니다." }, { status: 404 });
        // 지목하면 막힘 표시도 함께 켠다. DB 트리거(task_blocked_derive)와 같은 규칙이지만
        // 사유 텍스트는 **덮지 않는다** — 지목과 사유는 함께 존재할 수 있다 (§B1).
        set("blocked_by", bid);
        set("blocked", true);
        if (!task.blocked) set("blocked_since", new Date().toISOString());
        extraLogs.push(`${session.name}이(가) 차단 지정 — "${task.title}" ← #${bid} "${target.title}"`);
      } else {
        // "차단 없음" — 지목과 막힘 표시를 함께 푼다. 지정만 되고 해제가 안 되면 안 쓰인다.
        set("blocked_by", null);
        set("blocked", false);
        set("blocked_reason", null);
        set("blocked_since", null);
        extraLogs.push(`${session.name}이(가) 차단 해제 — "${task.title}"`);
      }
      blockChanged = true;
    }

    // 막힘(blocked) 플래그 — 상태와 별개. 표시 시 사유 필수, 해제 시 상태 유지.
    if (payload.blocked !== undefined) {
      const wantBlocked = payload.blocked === true;
      if (wantBlocked) {
        const reason = String(payload.blockedReason ?? "").trim().slice(0, 500);
        if (!reason) {
          return NextResponse.json({ error: "막힘 사유를 입력하세요." }, { status: 400 });
        }
        set("blocked", true);
        set("blocked_reason", reason);
        // 새로 막힘 표시할 때만 시각 갱신(이미 막힌 상태의 사유 수정은 시각 유지)
        if (!task.blocked) set("blocked_since", new Date().toISOString());
        // 같은 요청에서 blockedByTaskId 가 왔으면 그쪽이 정한 지목을 **덮지 않는다** (§B1).
        // 사유만 고치는 요청이 지목을 조용히 지우던 자리였다.
        if (!blockChanged) set("blocked_by", payload.blockedBy ? Number(payload.blockedBy) : null);
        extraLogs.push(
          task.blocked
            ? `${session.name}이(가) 막힘 사유 수정 — "${task.title}" (${reason})`
            : `${session.name}이(가) 막힘 표시 — "${task.title}" (사유: ${reason})`
        );
      } else if (task.blocked) {
        set("blocked", false);
        set("blocked_reason", null);
        set("blocked_since", null);
        set("blocked_by", null);
        extraLogs.push(`${session.name}이(가) 막힘 해제 — "${task.title}"`);
      }
    }

    // 100% ⇒ 완료 자동 (모순 "100%인데 대기" 방지). 명시적 상태 변경/이미 완료·중단·제안은 제외.
    let autoCompleted = false;
    if (
      payload.status === undefined &&
      nextProgress === 100 &&
      task.status !== "done" && task.status !== "dropped" && task.status !== "proposed"
    ) {
      set("status", "done");
      set("completed_at", new Date().toISOString());
      set("drop_reason", null);
      set("dropped_at", null);
      autoCompleted = true;
      statusLog = `${session.name}이(가) 진행률 100% 도달로 업무 완료 — "${task.title}"`;
    }

    if (setMap.size > 0) {
      const cols = Array.from(setMap.keys());
      const values = cols.map((c) => setMap.get(c));
      values.push(taskId);
      await query(
        `UPDATE task SET ${cols.map((c, i) => `${c} = $${i + 1}`).join(", ")}, updated_at = now()
          WHERE id = $${values.length}`,
        values
      );
    }
    if (visChanged) {
      await query(`UPDATE task SET visibility = $2, updated_at = now() WHERE parent_task_id = $1 AND visibility <> $2`, [taskId, payload.visibility]);
    }
    // 주담당이 된 사람은 함께하는 사람에서 빠진다(한 사람이 두 자리에 있지 않게)
    if (payload.assigneeId !== undefined && nextAssignee) {
      await query(`UPDATE task_member SET is_active = false, updated_at = now() WHERE task_id = $1 AND actor_id = $2 AND is_active`, [taskId, nextAssignee]);
    }
    if (nextMembers !== null) {
      const before = await query<{ actor_id: number }>(`SELECT actor_id FROM task_member WHERE task_id = $1 AND is_active`, [taskId]);
      const had = new Set(before.map((r) => r.actor_id));
      const added = nextMembers.filter((x) => !had.has(x));
      const removed = Array.from(had).filter((x) => !nextMembers!.includes(x));
      for (const a of added) {
        await query(
          `INSERT INTO task_member (task_id, actor_id, added_by) VALUES ($1, $2, $3)
           ON CONFLICT (task_id, actor_id) DO UPDATE SET is_active = true, added_by = EXCLUDED.added_by, updated_at = now()`,
          [taskId, a, session.id]);
      }
      if (removed.length) {
        await query(`UPDATE task_member SET is_active = false, updated_at = now() WHERE task_id = $1 AND actor_id = ANY($2)`, [taskId, removed]);
      }
      if (added.length || removed.length) {
        const names = await query<{ id: number; display_name: string }>(`SELECT id, display_name FROM actor WHERE id = ANY($1)`, [[...added, ...removed]]);
        const nm = (id: number) => names.find((n) => n.id === id)?.display_name ?? `#${id}`;
        const parts = [...added.map((a) => `+${nm(a)}`), ...removed.map((r) => `−${nm(r)}`)];
        extraLogs.push(`${session.name}이(가) 함께하는 사람 변경 (${parts.join(", ")}) — "${task.title}"`);
        for (const a of added) {
          await notify({ userId: a, type: "assign", refType: "task", refId: taskId, snippet: `함께하는 업무 · ${task.title}`, actorId: session.id });
        }
      }
    }

    // 진척 재계산 대상 목표 수집 (파트 B) — 변경 전 연결 목표부터.
    const affectedGoals = new Set<number>(affectedGoalsPre);
    // resolution 변경은 분모를 바꾸므로 상태 변경과 같은 취급을 한다 (§3 규칙 1).
    const statusChanged = (typeof payload.status === "string" && payload.status !== task.status)
      || autoCompleted || payload.resolution !== undefined;

    // "목표 없음" 명시 (지시 23-1) — 미지정(아직 안 정함)과 구분되는 정식 상태다.
    // goalIds 보다 먼저 본다. 둘 다 오면 goalSource 가 이긴다.
    //
    // 'inherited' 는 더 이상 **받지 않는다** (MD-P-2026-030 §A4). 상속이 없어졌으므로
    // 되돌아갈 곳도 없다. "목표 없음"을 푸는 요청은 'manual'(미지정)로 온다.
    if (payload.goalSource === "none" || payload.goalSource === "manual") {
      if (payload.goalSource === "none") {
        for (const g of await markGoalNone(taskId)) affectedGoalsPre.add(g);
        extraLogs.push(`${session.name}이(가) 목표 없음으로 지정 — "${task.title}"`);
      } else {
        await clearGoalNone(taskId);
        extraLogs.push(`${session.name}이(가) 목표 없음을 해제 — "${task.title}"`);
      }
    } else if (payload.goalSource === "inherited") {
      return NextResponse.json(
        { error: "목표 상속은 더 이상 지원하지 않습니다. 목표를 직접 고르거나 '목표 없음'을 선택하세요." },
        { status: 400 }
      );
    } else if (Array.isArray(payload.goalIds)) {
      // §A2 · 28-b — 하위 업무는 목표에 직접 연결할 수 없다.
      //   여태 막혀 있지 않았다. goal_task 에 행은 들어가는데 goalSubtreeTaskInput 이
      //   parent_task_id IS NULL 로 걸러서 진척에는 안 잡혔다 — "붙였는데 아무 일도
      //   안 일어나는" 조용한 실패다. 조용히 실패하느니 사유를 말하고 거절한다.
      //   승격·강등과 같은 요청으로 올 수 있으므로 **변경 후 상태**로 판단한다.
      const childErr = newParentId !== null ? await rejectGoalLinkIfChild(taskId) : null;
      if (childErr) return NextResponse.json({ error: childErr }, { status: 400 });
      const priorLinks = await query<{ goal_id: number }>(
        "SELECT goal_id FROM goal_task WHERE task_id = $1",
        [taskId]
      );
      priorLinks.forEach((l) => affectedGoals.add(l.goal_id));
      const priorSet = new Set(priorLinks.map((l) => l.goal_id));
      const goalIds = payload.goalIds.map(Number).filter((n: number) => Number.isInteger(n));
      await query("DELETE FROM goal_task WHERE task_id = $1", [taskId]);
      for (const goalId of goalIds) {
        // §B1·§B3 — 개인 업무는 **개인 목표에만** 붙는다. 팀 목표에 붙으면
        // 팀 진척 분모에 남의 개인 업무가 섞여 숫자로 존재가 새어 나간다.
        // 반대로 팀 업무를 남의 개인 목표에 붙이는 것도 막는다.
        // 후보를 분기까지 넓히면(§C3 §1) **여기도 같이 넓혀야 한다.** 안 그러면
        // 화면에는 분기 목표가 뜨고, 체크하면 이 SELECT 가 0행을 내고,
        // `ON CONFLICT DO NOTHING` 이 그것을 성공처럼 삼킨다 — 위 주석이 말한
        // 바로 그 "붙였는데 아무 일도 안 일어나는" 조용한 실패가 한 층 위에서 재현된다.
        // 검사기 §1F 가 「연결해도 값이 그대로다」로 잡았다.
        // 연간은 여전히 제외다 — 연간에 업무가 직접 붙으면 그 아래 분기가 영원히 빈다.
        await query(
          `INSERT INTO goal_task (goal_id, task_id)
           SELECT $1, $2 WHERE EXISTS (
             SELECT 1 FROM goal g WHERE g.id = $1 AND g.is_active = true
               AND g.period_type IN ('quarter', 'month')
               AND ($3 = 'team' OR (g.scope = 'personal' AND g.owner_actor_id = $4))
               AND (g.scope <> 'personal' OR g.owner_actor_id = $4)
           )
           ON CONFLICT DO NOTHING`,
          [goalId, taskId, nextVisibility, session.id]
        );
      }
      const changed = goalIds.length !== priorSet.size || goalIds.some((g: number) => !priorSet.has(g));
      if (changed) {
        // 직접 고른 순간부터 프로젝트를 따라가지 않는다 (§4)
        await markGoalManual(taskId);
        extraLogs.push(`${session.name}이(가) 연결 목표 변경 — "${task.title}"`);
      }
    }

    // 프로젝트를 바꿔도 목표 연결은 움직이지 않는다 (MD-P-2026-030 §A4 — 상속 폐지).

    // ── 28-a 하위의 변화는 **상위를 거쳐** 목표에 닿는다 ─────────────
    //
    // 하위 업무 자신은 목표에 붙을 수 없다(§A2). 대신 상위의 진척이 하위 완료율이므로
    // (lib/work/progress.ts 규칙 2) 하위가 완료되면 상위가 붙어 있는 목표의 값이 달라진다.
    //
    // **이 연결이 빠져 있었다.** 하위를 완료해도 목표는 옛값에 머물렀다 —
    // 실측(subtask-walk 28a-목표까지같은값)에서 0% 로 잡혔다.
    // 새 계산 경로를 만들지 않는다(28-a). 계산기는 그대로 두고 **재계산 대상만** 넓힌다.
    //
    // §A4 승격·강등은 **양쪽**의 분모를 바꾼다 — 떠난 상위는 하위가 하나 줄고,
    // 새 상위는 하나 는다. 한쪽만 재계산하면 옛 상위에 이 업무의 몫이 남는다.
    const rollupChanged =
      statusChanged || payload.progress !== undefined || payload.resolution !== undefined || parentChanged;
    if (rollupChanged) {
      const parents = new Set<number>();
      if (oldParentId !== null) parents.add(oldParentId);      // 강등 전 상위 = 지금 상위
      if (newParentId !== null) parents.add(newParentId);      // 승격·강등 후 상위
      for (const pid of Array.from(parents)) {
        const links = await query<{ goal_id: number }>(
          `SELECT goal_id FROM goal_task WHERE task_id = $1`, [pid]
        );
        for (const l of links) affectedGoals.add(l.goal_id);
      }
    }

    // 현재(변경 후) 연결 목표 — 상태 변경 시에도 재계산 대상.
    //
    // ⚠️ **진행률도 포함해야 한다** (MD-P-2026-024 회신 10 D-5 검증 중 발견).
    //    목표 진척은 소속 업무의 taskProgress 평균이고(§3 규칙 4), taskProgress 는
    //    task.progress 를 그대로 쓴다. 그런데 진행률만 바꾸면 여기 조건에 안 걸려
    //    **직접 연결된 목표가 재계산되지 않았다.** 상태를 건드릴 때까지 옛 숫자가 남았다.
    //    (예전에는 프로젝트 경유 목표만 progress 를 보고 있었고 직접 연결이 빠져 있었다.
    //     030 §A3 에서 프로젝트 경유가 사라졌으니, 이 한 곳이 유일한 경로다.)
    if (statusChanged || Array.isArray(payload.goalIds) || payload.progress !== undefined) {
      const nowLinks = await query<{ goal_id: number }>(
        "SELECT goal_id FROM goal_task WHERE task_id = $1",
        [taskId]
      );
      nowLinks.forEach((l) => affectedGoals.add(l.goal_id));
    }
    // 프로젝트 경유 재계산은 없앴다 (§A3) — 프로젝트는 목표 집계의 재료가 아니다.
    // 연결 체인(월→분기→연간) 즉시 재계산 — 홈·목표 화면에 바로 반영 (파트 B)
    for (const gid of Array.from(affectedGoals)) await recomputeGoalChain(gid);

    // ── §B4 이 업무가 완료되면, 이것 때문에 막혀 있던 업무들에게 알린다 ──
    //
    // **자동으로 해제하지 않는다.** 원인이 끝나도 다른 이유로 여전히 막혀 있을 수 있다.
    // 대신 활동에 남긴다 — 사람이 화면을 안 보고 있을 수 있다(§B4).
    if (statusChanged && payload.status === "done") {
      // 요청으로 생긴 업무 — 요청한 사람에게 완료를 알린다(0050)
      await notifyRequestDone(taskId, session.id);
      const waiting = await query<{ id: number; title: string; assignee_id: number | null }>(
        `SELECT id, title, assignee_id FROM task
          WHERE blocked_by = $1 AND is_active = true AND blocked = true`,
        [taskId]
      );
      for (const w of waiting) {
        await logActivity({
          userId: session.id, taskId: w.id, level: "success",
          message: `차단 원인 #${taskId} "${task.title}" 이(가) 완료됐습니다 — "${w.title}" 의 차단을 확인하세요`,
        });
        if (w.assignee_id) {
          await notify({
            userId: w.assignee_id, type: "assign", refType: "task", refId: w.id,
            snippet: `차단 원인 완료 · ${w.title}`, actorId: session.id,
          });
        }
      }
    }

    // 활동 타임라인(파트 5) — 의미 있는 변경만 기록: 상태·담당·진행률·목표연결.
    // (제목·설명 등 잡음성 필드는 제외. 코멘트는 코멘트 라우트가 기록.)
    for (const msg of extraLogs) {
      await logActivity({ userId: session.id, message: msg, taskId });
    }
    if (statusLog) {
      await logActivity({ userId: session.id, message: statusLog, taskId });
    }
    if (pushTo) {
      await pushNotify([pushTo], "assign", {
        title: `${session.name.replace(/ \(Claude\)$/, "")} 님이 업무를 넘겼습니다`, body: task.title,
        // 앱 안 알림과 같은 곳 — 내 업무 위에 상세(점검 2026-12)
        url: `/v3/my?task=${taskId}`, tag: `assign-${taskId}`,
      });
    }
    // 반복 업무를 끝냈으면 다음 회차 — 저장이 다 끝난 뒤에. 이미 만들었으면 null(한 회차에 하나)
    const finished = (payload.status === "done" && task.status !== "done") || autoCompleted;
    const next = finished ? await spawnNextOccurrence(taskId, session) : null;
    // 완료를 되돌렸으면(완료 → 다른 상태) 그 완료로 막 만든 다음 회차를 거둔다 — 다시 완료하면 새로 생긴다
    const reopened = task.status === "done" && payload.status !== undefined && payload.status !== "done";
    const withdrawn = reopened ? await withdrawNextOccurrence(taskId, session) : null;
    return NextResponse.json({ ok: true, next, withdrawn });
  } catch (error) {
    return jsonError(error);
  }
}

// PATCH — PUT과 동일(부분 수정). 상세 패널 인라인 자동저장이 사용.
export async function PATCH(request: Request, ctx: { params: { id: string } }) {
  return PUT(request, ctx);
}

// GET — 상세 패널용 단일 업무 전체 정보 (+ 영역·프로젝트·담당 이름, 연결 목표, 활동 로그)
export async function GET(_request: Request, { params }: { params: { id: string } }) {
  try {
    const session = await requireSession();
    const id = Number(params.id);
    const t = await queryOne<{
      id: number; title: string; description: string; status: string; priority: string;
      origin: string; work_type: string; area_id: number; area_name: string; area_color: string | null;
      project_id: number | null; project_name: string | null; color_key: string | null;
      assignee_id: number | null; assignee_name: string | null; created_by_name: string | null; created_by: number | null;
      start_date: string | null; due_date: string | null; drop_reason: string | null;
      progress: number; goal_ids: number[] | null;
      blocked: boolean; blocked_reason: string | null; blocked_since: string | null; blocked_by: number | null;
      resolution: string | null; parent_task_id: number | null; goal_source: string; visibility: string;
      parent_title: string | null; blocked_by_title: string | null; child_total: string; recur: string | null;
      child_counted: string; child_done: string;
    }>(
      `SELECT t.id, t.title, t.description, t.status, t.priority, t.origin, t.work_type,
              t.area_id, ar.name AS area_name, ar.color_key AS area_color,
              t.project_id, p.name AS project_name, p.color_key,
              t.assignee_id, a.display_name AS assignee_name, c.display_name AS created_by_name, t.created_by,
              t.start_date::text, t.due_date::text, t.drop_reason, t.progress,
              array_agg(gt.goal_id) FILTER (WHERE gt.goal_id IS NOT NULL) AS goal_ids,
              t.blocked, t.blocked_reason, t.blocked_since::text, t.blocked_by,
              t.resolution, t.parent_task_id, t.goal_source, t.visibility, t.recur,
              pt.title AS parent_title, bt.title AS blocked_by_title,
              (SELECT count(*) FROM task c WHERE c.parent_task_id = t.id AND c.is_active = true)::text AS child_total,
              (SELECT count(*) FROM task c WHERE c.parent_task_id = t.id AND ${countableSql("c")})::text AS child_counted,
              (SELECT count(*) FROM task c WHERE c.parent_task_id = t.id AND ${countableSql("c")}
                                             AND ${doneSql("c")})::text AS child_done
       FROM task t
       JOIN area ar ON ar.id = t.area_id
       LEFT JOIN project p ON p.id = t.project_id
       LEFT JOIN actor a ON a.id = t.assignee_id
       LEFT JOIN actor c ON c.id = t.created_by
       LEFT JOIN goal_task gt ON gt.task_id = t.id
       LEFT JOIN task pt ON pt.id = t.parent_task_id
       LEFT JOIN task bt ON bt.id = t.blocked_by
       WHERE t.id = $1 AND t.is_active = true
         AND ${visibleTaskSql("$2")}
       GROUP BY t.id, ar.name, ar.color_key, p.name, p.color_key, a.display_name, c.display_name,
                pt.title, bt.title`,
      [id, session.id]
    );
    // ⑨ 남의 개인 업무는 **404**. 403 이면 "그 id 는 존재한다"를 알려주는 셈이다 (§A3).
    //    조건을 쿼리에 넣었으므로 여기서 따로 분기하지 않는다 — 안 보이면 없는 것이다.
    if (!t) return NextResponse.json({ error: "업무를 찾을 수 없습니다." }, { status: 404 });

    const activity = await query<{ id: number; message: string; level: string; created_at: string; user_name: string | null }>(
      `SELECT al.id, al.message, al.level, al.created_at::text, u.display_name AS user_name
       FROM activity_log al LEFT JOIN actor u ON u.id = al.user_id
       WHERE al.task_id = $1 ORDER BY al.created_at DESC LIMIT 30`,
      [id]
    );

    return NextResponse.json({
      task: {
        id: t.id, title: t.title, description: t.description, status: t.status, priority: t.priority,
        origin: t.origin, workType: t.work_type, areaId: t.area_id, areaName: t.area_name, areaColor: t.area_color,
        projectId: t.project_id, projectName: t.project_name, colorKey: t.color_key,
        assigneeId: t.assignee_id, assigneeName: t.assignee_name, createdByName: t.created_by_name, createdById: t.created_by,
        canEdit: await canEditTask(session, { id: t.id, assignee_id: t.assignee_id, created_by: t.created_by, parent_task_id: t.parent_task_id }),
        // 함께하는 사람(0048) — 주담당은 assigneeId
        // 이 업무에 걸린 업무일지(2026-11) — 팀장은 모두, 그 밖에는 내 것만
        logs: await logsOfTask(t.id, session.id, isLeadUser(session)),
        members: await query<{ id: number; name: string }>(
          `SELECT tm.actor_id AS id, a.display_name AS name FROM task_member tm JOIN actor a ON a.id = tm.actor_id
            WHERE tm.task_id = $1 AND tm.is_active ORDER BY tm.created_at`, [t.id]),
        startDate: t.start_date, dueDate: t.due_date, dropReason: t.drop_reason,
        progress: t.progress ?? 0,
        goalIds: t.goal_ids ?? [],
        blocked: t.blocked ?? false,
        blockedReason: t.blocked_reason,
        blockedSince: t.blocked_since,
        blockedBy: t.blocked_by,
        // MD-P-2026-024 — 구조 필드
        resolution: t.resolution,
        parentTaskId: t.parent_task_id,
        parentTitle: t.parent_title,
        blockedByTitle: t.blocked_by_title,
        childCount: Number(t.child_total),
        // 실효 진척은 서버가 lib/work/progress.ts 로 계산한다 — 화면은 받아서 그리기만 한다 (§3).
        effectiveProgress: taskProgress({
          status: t.status, progress: t.progress ?? 0, resolution: t.resolution,
          childCounted: Number(t.child_counted), childDone: Number(t.child_done),
        }),
        rolledUpFromChildren: Number(t.child_counted) > 0,
        /**
         * **세는 방식을 화면이 말할 수 있게** 분모·분자를 그대로 보낸다
         * (MD-P-2026-035 §A). 「하위 업무로 계산 중」만으로는 왜 그 숫자인지
         * 모른다 — 「하위 2개 중 1개 완료」라야 읽는 사람이 되짚을 수 있다.
         *
         * `childCounted` 는 **집계 대상** 하위 수다(취소·중복은 빠진다).
         * `childCount` 와 다를 수 있고, 분모는 이쪽이다.
         */
        childCounted: Number(t.child_counted),
        childDone: Number(t.child_done),
        goalSource: t.goal_source,
        visibility: t.visibility,
        recur: t.recur,
        goalLink: await goalLinkInfo(id),
        // §A1 — 하위 업무 목록. 상위가 아니면 빈 배열이 아니라 **섹션 자체를 안 그린다**(§A2).
        //   그 판단은 화면이 parentTaskId 로 한다. 여기서는 사실만 준다.
        children: await childrenOf(id),
        // §B2 역방향 — 이 업무를 blocked_by 로 가리키는 업무들. "내가 무엇을 막고 있는가".
        //   방향을 헷갈리면 이 기능은 오히려 해롭다: 조건은 `bt.blocked_by = 이 업무` 다.
        blocking: await query<{ id: number; title: string }>(
          `SELECT bt.id, bt.title FROM task bt
            WHERE bt.blocked_by = $1 AND bt.is_active = true AND ${visibleTaskSql("$2", "bt")}
            ORDER BY bt.id`,
          [id, session.id]
        ),
        // §B4 — 원인이 완료됐는가. **자동 해제하지 않는다.** 화면이 안내만 띄운다.
        blockedByDone: t.blocked && t.blocked_by !== null
          ? !!(await queryOne<{ id: number }>(
              `SELECT id FROM task WHERE id = $1 AND status = 'done' AND is_active = true`,
              [t.blocked_by]))
          : false,
      },
      activity,
    });
  } catch (error) {
    return jsonError(error);
  }
}
