// 업무 목록 내보내기 (MD-P-2026-066 §C-3).
//
// ── 화면과 **같은 조건**이다 ────────────────────────────────────
//
// 지시서 §C-21: 「지금 화면에 보이는 것과 같은 조건으로 나온다.」
// 그래서 조건을 여기서 새로 안 읽고 안 건다 — `lib/work/list-query.ts` 의
// `parseListQuery()` · `selectRows()` 를 **화면과 똑같이** 부른다(§C-19).
//
// 이 파일이 혼자 하는 일은 셋뿐이다:
//   ① 재료를 DB 에서 긁어 온다 (권한 조건은 `visibleTaskSql` 그대로)
//   ② 고른 행을 글자로 바꾼다 (`lib/files/csv.ts` — BOM · 수식 주입 막기)
//   ③ 파일로 내려보낸다
//
// ── 권한은 **두 겹**이다 (§C-20) ────────────────────────────────
//
// SQL 이 `visibleTaskSql()` 로 남의 개인 업무를 빼고, `selectRows()` 가 행마다
// 한 번 더 묻는다. 두 번째 그물은 평소 아무것도 안 잡는다 — **안 잡히는 것이
// 정상이고, 그물이 없는 것이 사고다.** 화면은 막혀 있는데 파일로는 나가는
// 사고가 이 조합에서만 안 난다.
//
// ── 왜 `<a href>` 로만 부르는가 (§C-22) ────────────────────────
//
// 이 경로는 GET 이고, 부르면 전 건을 읽어 파일을 만든다. 화면이 `<Link>` 로
// 걸면 Next 가 **미리 불러오기**를 하면서 사람이 누르지 않아도 만들어진다.
// 그래서 단추는 평범한 `<a href>` 다 — 그 판단은 `TasksView` 쪽에 적어 뒀다.
import { requireSession } from "@/lib/core/auth";
import { query } from "@/lib/core/db";
import { jsonError } from "@/lib/core/api";
import { kstToday } from "@/lib/core/time";
import { visibleTaskSql } from "@/lib/core/visibility";
import { countableSql, doneSql, taskProgress } from "@/lib/work/progress";
import { STATUS_META } from "@/lib/work/task-view";
import { parseListQuery, selectRows, type SelectableRow } from "@/lib/work/list-query";
import { toCsv, csvFilename } from "@/lib/files/csv";
import { laneOf, matchEdFilter, parseEdFilter, type Lane } from "@/lib/work/task-filter";
import { priorityRank } from "@/lib/core/rules";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 열 이름. **사람이 읽는 말**이다 — 엑셀에서 그대로 머리줄이 된다. */
const HEADER = [
  "번호", "제목", "영역", "프로젝트", "상태", "우선순위", "담당", "시작일", "기한", "진척(%)",
] as const;

/** 우선순위 — 화면과 같은 말로 적는다. 영문 코드를 파일에 내보내지 않는다. */
const PRIORITY_LABEL: Record<string, string> = { urgent: "긴급", high: "높음", mid: "보통", low: "낮음" };

interface Row extends SelectableRow {
  priority: string;
  projectName: string | null;
  areaName: string;
  startDate: string | null;
  progress: number;
}

/**
 * 「전체 업무」 화면(2026-12 점검)의 내보내기 — `?view=ed&f=…&who=…&q=…`.
 * 조건은 화면과 **같은 함수**(lib/work/task-filter.ts)로 고른다. 글자 바꾸기는 위와 같은 `toCsv`(수식 주입 막기 · BOM).
 * 날짜는 표시 글자(「3일 지남」)가 아니라 YYYY-MM-DD 원래 값 — 엑셀에서 월별로 걸러 정리할 수 있게.
 */
const ED_HEADER = ["업무", "담당", "함께하는 사람", "카테고리", "상태", "우선순위", "지남", "공개", "반복", "시작일", "기한", "완료일", "등록일", "체크리스트", "목표", "메모"] as const;
const ED_STATUS: Record<string, string> = { todo: "시작 전", doing: "진행", review: "검토", hold: "보류", done: "완료", dropped: "중단" };
const LANE_ORDER: Lane[] = ["over", "doing", "todo", "done"];

async function edCsv(sessionId: number, url: URL, today: string): Promise<string> {
  const f = parseEdFilter(url.searchParams);
  const doneDays = Number(url.searchParams.get("doneDays"));
  const raw = await query<{
    id: number; title: string; description: string; status: string; priority: string; parent_task_id: number | null;
    area_id: number; area_name: string; assignee_id: number | null; assignee_name: string | null; visibility: string;
    start_date: string | null; due_date: string | null; done_on: string | null; made_on: string; recur: string | null;
    member_ids: number[] | null; member_names: string[] | null; goal_names: string[] | null; kids: number; kids_done: number;
  }>(
    `SELECT t.id, t.title, t.description, t.status, t.priority, t.parent_task_id, t.area_id, ar.name AS area_name,
            t.assignee_id, a.display_name AS assignee_name, t.visibility, t.start_date::text, t.due_date::text,
            (t.completed_at AT TIME ZONE 'Asia/Seoul')::date::text AS done_on, (t.created_at AT TIME ZONE 'Asia/Seoul')::date::text AS made_on, t.recur,
            (SELECT array_agg(tm.actor_id ORDER BY tm.created_at) FROM task_member tm WHERE tm.task_id = t.id AND tm.is_active) AS member_ids,
            (SELECT array_agg(ma.display_name ORDER BY tm.created_at) FROM task_member tm JOIN actor ma ON ma.id = tm.actor_id
              WHERE tm.task_id = t.id AND tm.is_active) AS member_names,
            (SELECT array_agg(g.title ORDER BY g.id) FROM goal_task gt JOIN goal g ON g.id = gt.goal_id WHERE gt.task_id = t.id) AS goal_names,
            (SELECT count(*)::int FROM task ck WHERE ck.parent_task_id = t.id AND ck.is_active AND ck.status <> 'dropped') AS kids,
            (SELECT count(*)::int FROM task ck WHERE ck.parent_task_id = t.id AND ck.is_active AND ck.status = 'done') AS kids_done
       FROM task t
       JOIN area ar ON ar.id = t.area_id
       LEFT JOIN actor a ON a.id = t.assignee_id
      WHERE t.is_active = true AND t.parent_task_id IS NULL AND t.status <> 'proposed'
        AND ${visibleTaskSql("$1")}
        AND ($2::int IS NULL OR NOT (t.status IN ('done','dropped')
             AND COALESCE(t.completed_at, t.dropped_at, t.updated_at) < now() - ($2::int || ' days')::interval))
      ORDER BY t.id`,
    [sessionId, Number.isInteger(doneDays) && doneDays > 0 ? doneDays : null]
  );
  const picked = raw
    .map((r) => ({ r, lane: laneOf({ status: r.status, dueDate: r.due_date }, today) }))
    .filter(({ r, lane }) => (f.lane === "all" || lane === f.lane) && matchEdFilter({
      parentTaskId: r.parent_task_id, status: r.status, dueDate: r.due_date, assigneeId: r.assignee_id, memberIds: r.member_ids ?? [],
      areaId: r.area_id, visibility: r.visibility, title: r.title, description: r.description, assigneeName: r.assignee_name, areaName: r.area_name,
    }, f))
    .sort((a, b) => LANE_ORDER.indexOf(a.lane) - LANE_ORDER.indexOf(b.lane)
      || (a.lane === "done" ? (b.r.done_on ?? "").localeCompare(a.r.done_on ?? "")
        : priorityRank(a.r.priority) - priorityRank(b.r.priority) || (a.r.due_date ?? "9999").localeCompare(b.r.due_date ?? "9999") || a.r.id - b.r.id));
  return toCsv(ED_HEADER, picked.map(({ r, lane }) => [
    r.title, r.assignee_name, (r.member_names ?? []).join(" / "), r.area_name, ED_STATUS[r.status] ?? r.status,
    PRIORITY_LABEL[r.priority] ?? r.priority, lane === "over" ? "지남" : "", r.visibility === "private" ? "비공개" : "팀",
    r.recur === "weekly" ? "매주" : r.recur === "monthly" ? "매월" : "",
    r.start_date, r.due_date, r.done_on, r.made_on, r.kids ? `${r.kids_done}/${r.kids}` : "",
    (r.goal_names ?? []).join(" / "), (r.description ?? "").replace(/\s+/g, " ").slice(0, 300),
  ]));
}

export async function GET(request: Request) {
  try {
    const session = await requireSession();
    const url = new URL(request.url);
    if (url.searchParams.get("view") === "ed") {
      const today = kstToday();
      const korean = encodeURIComponent(csvFilename("전체업무", today));
      return new Response(await edCsv(session.id, url, today), {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="${csvFilename("tasks", today)}"; filename*=UTF-8''${korean}`,
          "Cache-Control": "no-store",
        },
      });
    }
    // **주소를 화면과 같은 함수로 읽는다.** 여기서 `searchParams.get` 을 직접
    // 쓰기 시작하면 그 순간부터 두 벌이다.
    const q = parseListQuery(url.searchParams);
    const today = kstToday();

    const raw = await query<{
      id: number; title: string; status: string; priority: string;
      area_id: number; area_name: string; project_name: string | null;
      assignee_id: number | null; assignee_name: string | null;
      start_date: string | null; due_date: string | null;
      visibility: string; created_by: number | null;
      progress: number; resolution: string | null;
      child_counted: number; child_done: number;
      parent_task_id: number | null; completed_at: string | null; description: string;
    }>(
      `SELECT t.id, t.title, t.status, t.priority,
              t.area_id, ar.name AS area_name, p.name AS project_name,
              t.assignee_id, a.display_name AS assignee_name,
              t.start_date::text, t.due_date::text,
              t.visibility, t.created_by, t.progress, t.resolution,
              (SELECT count(*)::int FROM task ck
                WHERE ck.parent_task_id = t.id AND ${countableSql("ck")}) AS child_counted,
              (SELECT count(*)::int FROM task ck
                WHERE ck.parent_task_id = t.id AND ${countableSql("ck")}
                  AND ${doneSql("ck")}) AS child_done,
              t.parent_task_id, t.completed_at::text, t.description
         FROM task t
         JOIN area ar ON ar.id = t.area_id
         LEFT JOIN project p ON p.id = t.project_id
         LEFT JOIN actor a ON a.id = t.assignee_id
        WHERE t.is_active = true AND t.status <> 'proposed'
          AND ${visibleTaskSql("$1")}
        ORDER BY t.id`,
      [session.id]
    );

    const rows: Row[] = raw.map((r) => ({
      id: r.id, title: r.title, status: r.status, priority: r.priority,
      areaId: r.area_id, areaName: r.area_name, projectName: r.project_name,
      assigneeId: r.assignee_id, assigneeName: r.assignee_name,
      startDate: r.start_date, dueDate: r.due_date,
      visibility: r.visibility, createdById: r.created_by,
      // 진척은 **계산기 하나**를 지난다(28-a). 여기서 `t.progress` 를 그대로
      // 내보내면 하위를 가진 업무가 파일에서는 0%, 화면에서는 50% 가 된다.
      progress: taskProgress({
        status: r.status, progress: r.progress ?? 0, resolution: r.resolution,
        childCounted: r.child_counted, childDone: r.child_done,
      }),
      parentTaskId: r.parent_task_id, completedAt: r.completed_at,
      description: r.description,
      // 목록 행이 들고 다니는 칸(067 §B-8). CSV 는 이 값을 안 내보내지만,
      // **같은 함수를 지나려면 같은 모양**이어야 한다.
      goalIds: [],
    }));

    // **화면과 같은 함수.** 조건도 권한도 이 한 줄을 지난다.
    const picked = selectRows(rows, q, session.id, today);

    const body = toCsv(HEADER, picked.map((t) => [
      t.id, t.title, t.areaName, t.projectName,
      STATUS_META[t.status]?.label ?? t.status,
      PRIORITY_LABEL[t.priority] ?? t.priority,
      t.assigneeName, t.startDate, t.dueDate, t.progress,
    ]));

    /*
     * 파일 이름은 **두 벌**로 적는다. 헤더 값에 한글을 그대로 쓰면 Node 가
     * latin-1 만 받아서 던진다 — 내보내기 전체가 500 이 된다. 그래서
     * ASCII 이름을 `filename` 에, 한글 이름을 `filename*` 에 담는다.
     * 한글을 못 읽는 오래된 내려받개도 파일은 받는다.
     */
    const ascii = csvFilename("tasks", today);
    const korean = encodeURIComponent(csvFilename("업무", today));

    return new Response(body, {
      status: 200,
      headers: {
        // `charset=utf-8` 과 BOM 을 **둘 다** 둔다. 엑셀은 BOM 을 보고,
        // 브라우저·스프레드시트 웹앱은 헤더를 본다.
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${ascii}"; filename*=UTF-8''${korean}`,
        // 조건이 바뀌면 다른 파일이다. 캐시가 앞의 조건을 돌려주면
        // 「화면과 같은 조건」이 깨진다.
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return jsonError(error);
  }
}
