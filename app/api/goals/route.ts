// 목표 API (Phase 4 → 파트 A/B) — GET: 트리+진척(lib/goals/index.ts 단일 소스),
// POST: 팀 목표(lead) / 개인 목표(본인) 생성.
import { NextResponse } from "next/server";
import { unlinkedTaskSql } from "@/lib/work/progress";
import { requireSession } from "@/lib/core/auth";
import { query, queryOne } from "@/lib/core/db";
import { getGoalTree, recomputeGoalChain, kstTodayForGoals, validateGoalParent } from "@/lib/goals";
import { hasLead } from "@/lib/core/types";
import type { GoalPeriodType } from "@/lib/core/types";
import { logActivity } from "@/lib/activity";
import { jsonError } from "@/lib/core/api";
import { visibleTaskSql } from "@/lib/core/visibility";
import { periodEndOf, parentSpecOf, resolveParentId, type GoalPeriod } from "@/lib/goals/hierarchy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const session = await requireSession();
    const url = new URL(request.url);
    const yearParam = url.searchParams.get("year");
    const year = yearParam ? Number(yearParam) : undefined;
    const scopeParam = url.searchParams.get("scope");
    const scope = scopeParam === "team" || scopeParam === "personal" ? scopeParam : undefined;

    // 보관함 조회 (평면 목록) — 팀 목표와 **내** 개인 목표만(남의 개인 목표 이름은 내주지 않는다 · 트리와 같은 규칙)
    if (url.searchParams.get("archived") === "1") {
      const archived = await query<{
        id: number; title: string; period_type: string; period_start: string;
        scope: string; owner_name: string | null; parent_title: string | null;
      }>(
        `SELECT g.id, g.title, g.period_type, g.period_start::text, g.scope, o.display_name AS owner_name, pg.title AS parent_title
           FROM goal g LEFT JOIN actor o ON o.id = g.owner_actor_id LEFT JOIN goal pg ON pg.id = g.parent_id
          WHERE g.is_active = false AND (g.scope = 'team' OR g.owner_actor_id = $1)
            ${year ? `AND EXTRACT(YEAR FROM g.period_start) = ${Number(year)}` : ""}
          ORDER BY g.updated_at DESC, g.id DESC LIMIT 300`,
        [session.id]
      );
      return NextResponse.json({ archived });
    }

    const areaIds = (url.searchParams.get("area") ?? "")
      .split(",").map((x) => Number(x.trim())).filter((n) => Number.isInteger(n) && n > 0);
    const tree = await getGoalTree({
      year: Number.isFinite(year) ? year : undefined,
      scope, viewerId: session.id, isLead: hasLead(session.role), areaIds,
    });

    // 프로젝트→목표 연결은 없앴다 (MD-P-2026-030 §A1) — unlinkedProjects 도 함께 내린다.

    // 지시 21 — 목표에 안 붙은 업무. 이게 이 팀의 실제 문제다(프로젝트가 아니라).
    //
    // §B1 — 판정은 진척 계산기와 **같은 조각**(unlinkedTaskSql)에서 가져온다.
    //   예전에는 이 자리에 조건을 손으로 적어 뒀고, 진척 쪽에는 프로젝트 경유 경로가 있어서
    //   "배너는 미연결이라는데 진척에는 잡히는" 업무가 생겼다. 조건을 한 곳에 두면
    //   한쪽만 바뀌는 일이 구조적으로 불가능해진다.
    // §B3 — 이 목록이 배너 숫자이자 일괄 연결 화면의 행이다. 두 번 세지 않는다.
    const unlinkedTasks = await query<{
      id: number; title: string; status: string; progress: number;
      project_id: number | null; project_name: string | null;
      assignee_name: string | null; due_date: string | null; area_id: number;
    }>(
      `SELECT t.id, t.title, t.status, t.progress,
              t.project_id, p.name AS project_name,
              a.display_name AS assignee_name, t.due_date::text, t.area_id
         FROM task t
         LEFT JOIN project p ON p.id = t.project_id AND p.is_active = true
         LEFT JOIN actor   a ON a.id = t.assignee_id
        WHERE ${unlinkedTaskSql("t")}
          -- ⑧ 일괄 연결 화면 — 남의 개인 업무는 여기에도 오르지 않는다 (§A3).
          --    이 화면은 팀 월 목표에 붙이는 곳이라 **내 개인 업무도 뺀다**:
          --    개인 업무는 팀 목표에 붙일 수 없다(§B1). 붙일 수 없는 것을 목록에 두면
          --    누르는 순간 거부당한다.
          AND t.visibility = 'team'
        ORDER BY (t.project_id IS NULL), t.project_id, t.due_date NULLS LAST, t.id`
    );

    // 이번 달 월 목표 — 업무를 붙일 기본 후보 (지시 20-1)
    const monthGoals = await query<{ id: number; title: string; period_start: string }>(
      `SELECT id, title, period_start::text FROM goal
        WHERE is_active = true AND period_type = 'month' AND scope = 'team'
          AND period_start <= $1::date AND period_end >= $1::date
        ORDER BY id`,
      [kstTodayForGoals()]
    );

    // 월 목표의 Task 연결 편집용 — 활성 업무 목록 (Phase 5의 /api/tasks 전까지 최소 제공)
    const linkableTasks = await query<{
      id: number;
      title: string;
      status: string;
      assignee_name: string | null;
    }>(
      // 목표 편집 패널의 "연결 업무" 후보 — 남의 개인 업무는 후보에 없다 (§A3 ⑦).
      `SELECT t.id, t.title, t.status, a.display_name AS assignee_name
       FROM task t LEFT JOIN actor a ON a.id = t.assignee_id
       WHERE t.is_active = true AND t.status NOT IN ('dropped', 'proposed')
         AND ${visibleTaskSql("$1")}
       ORDER BY t.created_at DESC LIMIT 200`,
      [session.id]
    );
    return NextResponse.json({
      tree, linkableTasks,
      unlinkedTasks: unlinkedTasks.map((t) => ({
        id: t.id, title: t.title, status: t.status, progress: t.progress ?? 0,
        projectId: t.project_id, projectName: t.project_name,
        assigneeName: t.assignee_name, dueDate: t.due_date, areaId: t.area_id,
      })),
      monthGoals,
    });
  } catch (error) {
    return jsonError(error);
  }
}

const PERIOD_TYPES = ["year", "quarter", "month"] as const;

export async function POST(request: Request) {
  try {
    const session = await requireSession();
    const payload = await request.json();
    // 스코프: team=팀 목표(lead만 생성) / personal=개인 목표(본인만, owner=자기 강제)
    const scope = payload.scope === "personal" ? "personal" : "team";
    if (scope === "team" && !hasLead(session.role)) {
      return NextResponse.json({ error: "팀 목표는 팀장만 생성할 수 있습니다." }, { status: 403 });
    }

    const periodType = payload.periodType as string;
    if (!PERIOD_TYPES.includes(periodType as any)) {
      return NextResponse.json({ error: "period_type이 올바르지 않습니다." }, { status: 400 });
    }
    const title = String(payload.title ?? "").trim().slice(0, 200);
    if (!title) return NextResponse.json({ error: "제목을 입력하세요." }, { status: 400 });
    const periodStart = String(payload.periodStart ?? "");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(periodStart)) {
      return NextResponse.json({ error: "기간(YYYY-MM-DD)이 필요합니다." }, { status: 400 });
    }
    // 끝날짜는 묻지 않는다 — 주기와 시작일이 정한다 (§A1).
    const periodEnd = periodEndOf(periodType as GoalPeriod, periodStart);

    // ── §A-신1 위치가 상위를 결정한다 ────────────────────────────────
    //
    // 1순위는 기간이 아니라 **어디서 만들었는가**다.
    // 분기 섹션의 "+ 월 목표" 를 누른 사람은 이미 어느 분기 아래에 만들지 알고 있다.
    // 그 사실을 버리고 기간으로 다시 계산해 묻는 것이 잘못이었다 —
    // 이 팀은 분기를 "큰 과제"로 쓰기 때문에 한 분기에 목표가 넷이고,
    // 기간만으로는 영영 하나로 좁혀지지 않는다.
    //
    // 기간 자동 귀속은 **폴백**이다. 후보가 정확히 하나일 때만 붙는다 (A-신1-4).
    const ownerActorIdEarly = scope === "personal" ? session.id : null;
    const placedParentId = payload.placedParentId ? Number(payload.placedParentId) : null;
    const { parentId: derivedParent, candidates } = await resolveParentId({
      periodType: periodType as GoalPeriod, periodStart, scope,
      ownerActorId: ownerActorIdEarly,
      preferred: payload.preferredParentId ? Number(payload.preferredParentId) : null,
    });
    // 출처를 남긴다 — placed 는 기간을 바꿔도 따라가지 않는다 (A-신1-5).
    let parentSource: "derived" | "placed" | "manual" = "derived";

    // §A2 — 상위가 없을 때 **조용히 만들지 않는다.** 화면이 물어보고,
    // 사용자가 체크했을 때만 같은 저장 안에서 함께 만든다.
    let parentId = derivedParent;
    let createdParent: { id: number; title: string } | null = null;

    // 만든 자리가 있으면 그게 이긴다. 기간 계산보다 먼저 본다.
    if (placedParentId) {
      const ok = await queryOne<{ id: number }>(
        `SELECT id FROM goal WHERE id = $1 AND is_active = true AND scope = $2
           AND period_type = $3
           AND ($4::int IS NULL OR owner_actor_id = $4)`,
        [placedParentId, scope,
         periodType === "month" ? "quarter" : "year",
         scope === "personal" ? ownerActorIdEarly : null]
      );
      if (!ok) return NextResponse.json({ error: "만든 자리의 상위 목표를 찾을 수 없습니다." }, { status: 400 });
      parentId = ok.id;
      parentSource = "placed";
    }

    const wantParent = payload.createParent && String(payload.createParent.title ?? "").trim();
    if (parentId === null && candidates.length === 0 && wantParent) {
      const spec = parentSpecOf(periodType as GoalPeriod, periodStart);
      if (spec) {
        if (scope === "team" && !hasLead(session.role)) {
          return NextResponse.json({ error: "팀 목표는 팀장만 생성할 수 있습니다." }, { status: 403 });
        }
        const pTitle = String(payload.createParent.title).trim().slice(0, 200);
        const made = await queryOne<{ id: number }>(
          `INSERT INTO goal (parent_id, period_type, period_start, period_end, title, scope, owner_actor_id)
           VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
          [
            // 분기를 만들 때 그 해 연간이 하나뿐이면 거기에 붙인다 — 여기서도 같은 규칙이다.
            (await resolveParentId({ periodType: spec.periodType, periodStart: spec.periodStart, scope, ownerActorId: ownerActorIdEarly })).parentId,
            spec.periodType, spec.periodStart, periodEndOf(spec.periodType, spec.periodStart),
            pTitle, scope, ownerActorIdEarly,
          ]
        );
        parentId = made!.id;
        createdParent = { id: made!.id, title: pTitle };
        // 방금 만든 상위에 붙인 것은 사람이 정한 것과 같다 — 기간을 바꿔도 따라가지 않는다.
        parentSource = "placed";
        await logActivity({
          userId: session.id,
          message: `${session.name}이(가) 상위 ${spec.periodType === "year" ? "연간" : "분기"} 목표 함께 생성 — "${pTitle}"`,
        });
      }
    }

    // 검증은 수정 경로와 **같은 함수**를 쓴다 (지시 27-2). 계산한 값이라도 통과시켜 본다 —
    // 계산이 틀렸을 때 조용히 잘못된 트리를 만드는 것보다 400 이 낫다.
    const parentErr = await validateGoalParent({
      goalId: null, parentId, periodType: periodType as GoalPeriodType, scope, viewerId: session.id,
    });
    if (parentErr) return NextResponse.json({ error: parentErr }, { status: 400 });

    // 27-4 — 같은 주기·같은 기간에 같은 제목이 이미 있으면 **알려만 준다.**
    // 저장은 막지 않는다 (B-2 와 같은 원칙: 판단은 사람이 한다).
    const twin = await queryOne<{ id: number }>(
      `SELECT id FROM goal
        WHERE is_active = true AND period_type = $1 AND period_start = $2::date
          AND scope = $3 AND btrim(lower(title)) = btrim(lower($4))
        LIMIT 1`,
      [periodType, periodStart, scope, title]
    );

    // 개인 목표는 owner=자기 강제. 팀 목표는 owner=null(전원 공유), area_id 연결 가능.
    const ownerActorId = scope === "personal" ? session.id : null;
    const areaId = scope === "team" && payload.areaId ? Number(payload.areaId) : null;

    const goal = await queryOne<{ id: number }>(
      `INSERT INTO goal (parent_id, period_type, period_start, period_end, title, description,
                         target_metric, target_value, progress_mode, owner_actor_id, project_id, scope, area_id,
                         goal_parent_source)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING id`,
      [
        parentId,
        periodType,
        periodStart,
        periodEnd,
        title,
        String(payload.description ?? "").slice(0, 2000),
        payload.targetMetric ? String(payload.targetMetric).slice(0, 100) : null,
        payload.targetValue != null && payload.targetValue !== "" ? Number(payload.targetValue) : null,
        payload.progressMode === "manual" ? "manual" : "auto",
        ownerActorId,
        payload.projectId ? Number(payload.projectId) : null,
        scope,
        areaId,
        // 전역 "+ 새 목표" 에서 골라 보낸 것도 사람이 정한 것이다 (A-신1-3).
        parentSource === "derived" && payload.preferredParentId ? "placed" : parentSource,
      ]
    );
    // 진척 초기화(연결 없으면 null) + 상위 체인 재계산 (파트 B)
    if (goal) await recomputeGoalChain(goal.id);
    await logActivity({
      userId: session.id,
      message: `${session.name}이(가) ${scope === "personal" ? "개인 " : "팀 "}${periodType === "year" ? "연간" : periodType === "quarter" ? "분기" : "월"} 목표 생성${scope === "personal" ? "" : ` — "${title}"`}`,
    });
    // 27-4 — 막지 않고 알려만 준다. 저장을 먼저 끝낸 뒤 사실을 얹는다.
    return NextResponse.json({
      goal,
      parentId,
      parentSource,
      // 후보가 여럿인데 아직 안 골랐으면 화면이 고르게 해야 한다 (§A3)
      parentCandidates: parentId === null && candidates.length > 1 ? candidates : undefined,
      createdParent: createdParent ?? undefined,
      ...(twin ? { duplicateTitleOf: twin.id } : {}),
    });
  } catch (error) {
    return jsonError(error);
  }
}
