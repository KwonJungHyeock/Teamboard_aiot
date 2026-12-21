import { query } from "../core/db";
import { visibleTaskSql } from "../core/visibility";
import type { ActivityEntry } from "../core/types";

export async function logActivity(params: {
  userId?: number | null;
  assistantId?: number | null;
  message: string;
  level?: "info" | "success" | "warn" | "error";
  taskId?: number | null; // 상세 패널 활동 타임라인용 (해당 업무에 귀속)
}): Promise<void> {
  await query(
    `INSERT INTO activity_log (user_id, assistant_id, message, level, task_id) VALUES ($1, $2, $3, $4, $5)`,
    [params.userId ?? null, params.assistantId ?? null, params.message, params.level ?? "info", params.taskId ?? null]
  );
}

/**
 * @param userId    지정하면 그 사람의 로그만 (내 활동 탭)
 * @param viewerId  전체 보기(userId 없음)일 때 **보는 사람**. 개인 업무 줄을 거르는 데 쓴다.
 */
export async function recentActivity(
  limit = 30,
  userId?: number,
  viewerId?: number
): Promise<ActivityEntry[]> {
  if (userId) {
    return query<ActivityEntry>(
      `SELECT a.*, u.display_name AS user_name FROM activity_log a
       LEFT JOIN actor u ON u.id = a.user_id
       WHERE a.user_id = $1 ORDER BY a.created_at DESC LIMIT $2`,
      [userId, limit]
    );
  }
  // ③ 팀 활동 로그 — 남의 개인 업무에 달린 줄은 뺀다 (MD-P-2026-025 §A3).
  //    로그 문구에 업무 제목이 들어가므로 줄이 남으면 제목이 그대로 샌다.
  //    viewer 를 모르는 호출(내부 도구 등)은 개인 업무 줄을 전부 뺀다 — 안전한 쪽으로.
  return query<ActivityEntry>(
    `SELECT a.*, u.display_name AS user_name FROM activity_log a
     LEFT JOIN actor u ON u.id = a.user_id
     LEFT JOIN task t ON t.id = a.task_id
     WHERE t.id IS NULL OR ${viewerId === undefined ? "t.visibility = 'team'" : visibleTaskSql("$2")}
     ORDER BY a.created_at DESC LIMIT $1`,
    viewerId === undefined ? [limit] : [limit, viewerId]
  );
}

// 활동 기록의 상태 원문(todo · doing …)을 화면 말로 바꾼다 — LIVE 줄 · 최근 활동 창이 같은 말을 쓴다
const STATUS_WORD: Record<string, string> = { proposed: "제안", todo: "시작 전", doing: "진행", review: "검토", done: "완료", dropped: "중단" };
export const humanizeActivity = (m: string) => m.replace(/\b(proposed|todo|doing|review|done|dropped)\b/g, (w) => STATUS_WORD[w] ?? w);

// 시험으로 만든 줄 — 점검 스크립트의 「[검사]」 · 「ZZ…」 표시, 제목이 「테스트」 · 「test」 뿐인 업무. LIVE 줄 · 최근 활동에 올리지 않는다(2026-12-17)
const TEST_TITLE = /"\s*(\[검사\][^"]*|ZZ[^"]*|(테스트|test|ㅌㅅㅌ)\s*\d*)\s*"/i;
export const isTestLine = (message: string) => message.includes("[검사]") || TEST_TITLE.test(message);
