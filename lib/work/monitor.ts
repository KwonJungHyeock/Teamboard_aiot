// 업무 현황(디자인 v1.0 · DESIGN.md 5.2) — 팀원 · 목표 미니바 · 팀원별 최근 활동.
// 업무 숫자는 화면이 `/api/tasks` 로 센다(같은 거르개). 여기서는 업무 밖의 것만 모은다.
//
// 마지막 활동 시각은 팀 활동(`activity_log` · `activity`)에서만 온다 — lib/work/control.ts 와 같은 기준.
// 최근 활동 줄은 남의 비공개 업무에 달린 것을 뺀다(줄에 업무 제목이 들어 있다).
// **서버 전용.**
import { query } from "../core/db";
import { visibleTaskSql } from "../core/visibility";
import { kstToday } from "../core/time";
import { elapsedRatio } from "./progress";
import { teamLayout } from "../home/team";

export interface MonPerson { id: number; name: string; lastSeen: string | null; feed: { message: string; at: string }[] }
export interface MonGoal { id: number; level: "year" | "quarter" | "month"; title: string; progress: number; expect: number }
/** 최근 7일 사용(팀장만) — days 는 6일 전 → 오늘, 그날 무엇이든 남겼으면 true. 새로 모으지 않고 있는 기록만 센다 */
export interface MonUsage { days: boolean[]; made: number; done: number; logs: number }
export interface MonData { today: string; people: MonPerson[]; goals: MonGoal[]; usage?: Record<number, MonUsage> }

export async function getMonitor(viewerId: number, lead = false): Promise<MonData> {
  const today = kstToday();
  const [all, lay] = await Promise.all([query<{ id: number; name: string; last_seen: string | null }>(
    `SELECT a.id, a.display_name AS name,
            greatest((SELECT max(l.created_at) FROM activity_log l WHERE l.user_id = a.id),
                     (SELECT max(v.created_at) FROM activity v WHERE v.actor_id = a.id))::text AS last_seen
       FROM actor a LEFT JOIN account ac ON ac.actor_id = a.id
      WHERE a.type = 'human' AND a.is_active AND coalesce(ac.role, 'member') <> 'viewer'
      ORDER BY (ac.role IN ('admin','lead')) DESC NULLS LAST, a.id`), teamLayout()]);
  // 팀 소개의 「사람 정하기」와 같은 사람 · 순서 — 숨긴 계정(관리자 등)은 팀 표에 없다(2026-12-21)
  const hidden = new Set(lay.hidden), rank = (id: number) => { const i = lay.order.indexOf(id); return i < 0 ? lay.order.length : i; };
  const people = all.filter((p) => !hidden.has(p.id)).sort((a, b) => rank(a.id) - rank(b.id));
  const feed = await query<{ user_id: number; message: string; at: string }>(
    `SELECT x.user_id, x.message, x.at FROM (
       SELECT l.user_id, l.message, l.created_at::text AS at,
              row_number() OVER (PARTITION BY l.user_id ORDER BY l.created_at DESC) AS n
         FROM activity_log l LEFT JOIN task t ON t.id = l.task_id
        WHERE l.user_id IS NOT NULL AND coalesce(l.level, 'info') NOT IN ('warn','error')
          AND (t.id IS NULL OR ${visibleTaskSql("$1")})) x
      WHERE x.n <= 6 ORDER BY x.at DESC`, [viewerId]);
  const goals = await query<{ id: number; title: string; period_type: "year" | "quarter" | "month"; period_start: string; period_end: string; progress: number | null }>(
    `SELECT DISTINCT ON (g.period_type) g.id, g.title, g.period_type, g.period_start::text, g.period_end::text, g.progress
       FROM goal g
      WHERE g.is_active AND g.scope = 'team' AND g.period_start <= $1::date AND g.period_end >= $1::date
      ORDER BY g.period_type, g.parent_id NULLS FIRST, g.id`, [today]);
  const order = { year: 0, quarter: 1, month: 2 } as const;
  const usage = lead ? await usageOf(today) : undefined;
  return {
    usage,
    today,
    people: people.map((p) => ({
      id: p.id, name: p.name, lastSeen: p.last_seen,
      feed: feed.filter((f) => f.user_id === p.id).map((f) => ({ message: f.message, at: f.at })),
    })),
    goals: goals.sort((a, b) => order[a.period_type] - order[b.period_type]).map((g) => ({
      id: g.id, level: g.period_type, title: g.title, progress: Math.round(g.progress ?? 0),
      expect: Math.round(elapsedRatio(g.period_start, g.period_end, today) * 100),
    })),
  };
}

/**
 * 사람별 최근 7일 — 그날 남긴 것(팀 활동 줄 · 업무 등록 · 완료 · 업무일지 · 하루 한 줄)이 있으면 「쓴 날」.
 * 숫자는 팀 공개 업무만 센다(비공개 업무 수는 팀장에게도 보이지 않게).
 */
async function usageOf(today: string): Promise<Record<number, MonUsage>> {
  const rows = await query<{ who: number; day: string; made: number; done: number; logs: number }>(
    `WITH ev AS (
       SELECT l.user_id AS who, (l.created_at AT TIME ZONE 'Asia/Seoul')::date AS day, 0 AS made, 0 AS done, 0 AS logs
         FROM activity_log l WHERE l.user_id IS NOT NULL AND l.created_at >= now() - interval '8 days'
       UNION ALL
       SELECT t.created_by, (t.created_at AT TIME ZONE 'Asia/Seoul')::date, 1, 0, 0
         FROM task t WHERE t.is_active AND t.visibility = 'team' AND t.created_by IS NOT NULL AND t.created_at >= now() - interval '8 days'
       UNION ALL
       SELECT t.assignee_id, (t.completed_at AT TIME ZONE 'Asia/Seoul')::date, 0, 1, 0
         FROM task t WHERE t.is_active AND t.visibility = 'team' AND t.status = 'done' AND t.assignee_id IS NOT NULL AND t.completed_at >= now() - interval '8 days'
       UNION ALL
       SELECT w.owner_actor_id, (w.created_at AT TIME ZONE 'Asia/Seoul')::date, 0, 0, 1
         FROM work_log w WHERE w.is_active AND w.created_at >= now() - interval '8 days'
       UNION ALL
       SELECT d.actor_id, (d.updated_at AT TIME ZONE 'Asia/Seoul')::date, 0, 0, 0
         FROM daily_note d WHERE d.updated_at >= now() - interval '8 days')
     SELECT who, day::text, sum(made)::int AS made, sum(done)::int AS done, sum(logs)::int AS logs
       FROM ev WHERE day > $1::date - 7 AND day <= $1::date GROUP BY who, day`, [today]);
  const out: Record<number, MonUsage> = {};
  const idx = (d: string) => 6 - Math.round((Date.parse(today) - Date.parse(d)) / 86400000);
  for (const r of rows) {
    const u = (out[r.who] ??= { days: Array(7).fill(false), made: 0, done: 0, logs: 0 });
    const i = idx(r.day);
    if (i >= 0 && i < 7) u.days[i] = true;
    u.made += r.made; u.done += r.done; u.logs += r.logs;
  }
  return out;
}
