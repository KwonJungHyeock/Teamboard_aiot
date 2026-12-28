// 팀 소개 — 슬로건 한 줄 + 사람마다 직급 · 직책 · 파트 · 업무 범위 (2026-12-16 대표).
// 이름 · 사람 목록은 actor 에서 읽고, 소개 글은 config 두 칸에 둔다(코드 · 저장소에는 이름을 싣지 않는다).
//   team_intro    — { slogan, line, does, ways } 팀장 · 관리자만 고친다(맡은 일 · 일하는 방식은 한 줄에 하나)
//   team_profiles — { [actorId]: TeamProfile }  본인 또는 팀장 · 관리자. 한 사람 몫만 합쳐 쓴다(동시에 고쳐도 남의 칸을 덮지 않는다)
//   team_layout   — { order: actorId[], hidden: actorId[] }  팀장 · 관리자. 보일 사람 · 순서(「사람 정하기」 — 붙여넣기로 한 번에)
//   숨긴 사람은 팀 소개에 보이지 않는다.
// Claude 를 거친 세션은 읽기만 한다.
import { query, queryOne } from "../core/db";
import { viaClaude } from "../ai/claude-guard";
import { isLeadUser } from "../work/task-permission";
import type { SessionUser } from "../core/types";

export class TeamError extends Error { constructor(msg: string, public status = 400) { super(msg); } }

/** photo — 브라우저에서 줄인 사진(data URL, 480×600 안팎 · 150KB 안). 저장소가 아니라 DB(config)에 둔다 */
export interface TeamProfile { rank: string; title: string; part: string; scope: string[]; photo: string }
export interface TeamIntro { slogan: string; line: string; does: string[]; ways: string[] }
export interface TeamMember {
  id: number; name: string; role: string | null; profile: TeamProfile;
  /** 지금 맡은 팀 업무 둘 — 진행 · 검토 먼저, 그다음 기한 가까운 순(2026-12-17). 누구에게 물을지 보이게 */
  now: { id: number; title: string; status: string }[];
}
export interface TeamView {
  intro: TeamIntro; members: TeamMember[]; canLead: boolean; meId: number; readOnly: boolean;
  /** 지금 기간에 걸친 팀 목표(분기 → 월 → 연) — 진척은 목표 탭이 저장한 값 */
  goals: { id: number; title: string; period: string; progress: number | null }[];
  /** 팀 업무 현황(공개 팀 업무 · 위 업무만) — 2026-12-17 대표: 플랫폼 업무 현황 · 팀 파악 */
  work: TeamWork;
  /** 앞으로 2주 팀 일정 */
  events: { id: number; title: string; date: string; time: string }[];
  /** 팀장 · 관리자에게만 — 숨긴 사람(「사람 정하기」에서 다시 보이게) */
  hidden: { id: number; name: string }[];
}
export interface TeamWork {
  /** 진행 · 검토 · 시작 전 · 기한 지남(보류 빼고) · 이번 주(일요일까지) 마감 · 이번 달 끝냄 */
  doing: number; review: number; todo: number; late: number; dueWeek: number; doneMonth: number;
  /** 카테고리마다 — 남은 일이 있거나 이번 달 끝낸 일이 있는 것만 */
  areas: { id: number; name: string; todo: number; doing: number; review: number; doneMonth: number }[];
  /** 이번 주 안 마감 + 2주 안에 지난 것(보류 빼고, 더 오래된 건 「늦음」 숫자에만) — 기한 순 */
  due: { id: number; title: string; due: string; start: string; who: number | null; whoName: string | null; status: string }[];
  /** 최근 끝낸 일 — at 은 끝낸 날(KST YYYY-MM-DD) */
  done: { id: number; title: string; at: string; who: number | null; whoName: string | null }[];
}
/** 슬로건을 아직 안 정했을 때 — `*낱말*` 은 강조 */
export const DEFAULT_INTRO: TeamIntro = {
  slogan: "Come *grow* with us", line: "문제를 푸는 만큼, 함께 자랍니다",
  does: ["AI 로봇 교육 플랫폼 기획 · 운영", "수업 콘텐츠 기획 · 제작", "학교 · 고객 지원과 데이터 분석"],
  ways: ["일은 「+ 업무」로 남기고 담당을 정한다", "하루 한 줄로 오늘 한 일을 남긴다", "막히면 혼자 붙잡지 말고 바로 묻는다"],
};
const lines = (v: unknown, n: number) => (Array.isArray(v) ? v : []).map((x) => str(x, 60)).filter(Boolean).slice(0, n);

const INTRO = "team_intro";
const LAYOUT = "team_layout";
const PROFILES = "team_profiles";
const EMPTY: TeamProfile = { rank: "", title: "", part: "", scope: [], photo: "" };
const PHOTO = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
const PHOTO_MAX = 150_000;

const str = (v: unknown, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
function cleanProfile(v: unknown): TeamProfile {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const scope = (Array.isArray(o.scope) ? o.scope : []).map((x) => str(x, 40)).filter(Boolean).slice(0, 8);
  const photo = typeof o.photo === "string" && o.photo.length <= PHOTO_MAX && PHOTO.test(o.photo) ? o.photo : "";
  return { rank: str(o.rank, 20), title: str(o.title, 30), part: str(o.part, 20), scope, photo };
}

/** 팀 소개의 「사람 정하기」 — 보일 순서 · 숨긴 사람. 담당 거르기도 이 기준을 쓴다(lib meta) */
export async function teamLayout(): Promise<{ order: number[]; hidden: number[] }> {
  const lay = await queryOne<{ value: Record<string, unknown> }>(`SELECT value FROM config WHERE key = $1`, [LAYOUT]);
  return { order: nums(lay?.value?.order), hidden: nums(lay?.value?.hidden) };
}

export async function getTeam(s: SessionUser): Promise<TeamView> {
  const [intro, prof, all, lay] = await Promise.all([
    queryOne<{ value: Record<string, unknown> }>(`SELECT value FROM config WHERE key = $1`, [INTRO]),
    queryOne<{ value: Record<string, unknown> }>(`SELECT value FROM config WHERE key = $1`, [PROFILES]),
    query<{ id: number; name: string; role: string | null }>(
      `SELECT a.id, a.display_name AS name, ac.role
         FROM actor a LEFT JOIN account ac ON ac.actor_id = a.id
        WHERE a.type = 'human' AND a.is_active AND (ac.role IS NULL OR ac.role <> 'viewer')
        ORDER BY CASE ac.role WHEN 'lead' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END, a.id`),
    queryOne<{ value: Record<string, unknown> }>(`SELECT value FROM config WHERE key = $1`, [LAYOUT]),
  ]);
  // 보일 사람 · 순서 — 정한 순서 먼저, 안 정한 사람은 그 뒤 원래 순서
  const order = nums(lay?.value?.order), hiddenIds = new Set(nums(lay?.value?.hidden));
  const rank = (id: number) => { const i = order.indexOf(id); return i < 0 ? order.length : i; };
  const people = all.filter((p) => !hiddenIds.has(p.id)).sort((a, b) => rank(a.id) - rank(b.id));
  const visible = people.map((p) => p.id);
  // 지금 맡은 팀 업무(공개 · 살아 있음 · 위 업무) 둘
  const TEAM = `t.is_active AND t.visibility = 'team' AND t.parent_task_id IS NULL`;
  const TODAY = `(now() AT TIME ZONE 'Asia/Seoul')::date`;
  const SUNDAY = `(${TODAY} + (7 - EXTRACT(ISODOW FROM ${TODAY})::int))`;
  const MONTH = `date_trunc('month', now() AT TIME ZONE 'Asia/Seoul')`;
  const [nowRows, goals, events, sums, areas, due, done] = await Promise.all([
    query<{ aid: number; id: number; title: string; status: string }>(
      `SELECT x.aid, x.id, x.title, x.status FROM (
         SELECT t.assignee_id AS aid, t.id, t.title, t.status,
                row_number() OVER (PARTITION BY t.assignee_id
                  ORDER BY CASE t.status WHEN 'doing' THEN 0 WHEN 'review' THEN 1 ELSE 2 END, t.due_date NULLS LAST, t.id DESC) AS k
           FROM task t
          WHERE ${TEAM} AND t.status IN ('todo','doing','review') AND t.assignee_id = ANY($1::int[])) x
        WHERE x.k <= 2 ORDER BY x.aid, x.k`, [visible]),
    query<{ id: number; title: string; period: string; progress: string | null }>(
      `SELECT g.id, g.title, g.period_type AS period, g.progress::text AS progress FROM goal g
        WHERE g.is_active AND g.scope = 'team' AND (now() AT TIME ZONE 'Asia/Seoul')::date BETWEEN g.period_start AND g.period_end
        ORDER BY CASE g.period_type WHEN 'quarter' THEN 0 WHEN 'month' THEN 1 ELSE 2 END, g.id LIMIT 4`),
    query<{ id: number; title: string; date: string; time: string }>(
      `SELECT e.id, e.title, to_char(e.start_at AT TIME ZONE 'Asia/Seoul', 'YYYY-MM-DD') AS date,
              CASE WHEN (e.start_at AT TIME ZONE 'Asia/Seoul')::time = '00:00' THEN '' ELSE to_char(e.start_at AT TIME ZONE 'Asia/Seoul', 'HH24:MI') END AS time
         FROM event e
        WHERE e.is_active AND e.is_team AND e.end_at > now() AND e.start_at < now() + interval '14 days'
        ORDER BY e.start_at LIMIT 5`),
    queryOne<Omit<TeamWork, "areas" | "due" | "done">>(
      `SELECT count(*) FILTER (WHERE t.status = 'doing')::int AS doing, count(*) FILTER (WHERE t.status = 'review')::int AS review,
              count(*) FILTER (WHERE t.status = 'todo')::int AS todo,
              count(*) FILTER (WHERE t.status IN ('todo','doing','review') AND t.due_date < ${TODAY})::int AS late,
              count(*) FILTER (WHERE t.status IN ('todo','doing','review') AND t.due_date BETWEEN ${TODAY} AND ${SUNDAY})::int AS "dueWeek",
              count(*) FILTER (WHERE t.status = 'done' AND (t.completed_at AT TIME ZONE 'Asia/Seoul') >= ${MONTH})::int AS "doneMonth"
         FROM task t WHERE ${TEAM}`),
    query<TeamWork["areas"][number]>(
      `SELECT a.id, a.name,
              count(t.id) FILTER (WHERE t.status = 'todo')::int AS todo, count(t.id) FILTER (WHERE t.status = 'doing')::int AS doing,
              count(t.id) FILTER (WHERE t.status = 'review')::int AS review,
              count(t.id) FILTER (WHERE t.status = 'done' AND (t.completed_at AT TIME ZONE 'Asia/Seoul') >= ${MONTH})::int AS "doneMonth"
         FROM area a LEFT JOIN task t ON t.area_id = a.id AND ${TEAM}
        WHERE a.is_active GROUP BY a.id, a.name, a.sort_order ORDER BY a.sort_order, a.id`),
    query<TeamWork["due"][number]>(
      `SELECT t.id, t.title, t.due_date::text AS due,
              LEAST(t.due_date, COALESCE(t.start_date, (t.created_at AT TIME ZONE 'Asia/Seoul')::date))::text AS start, t.assignee_id AS who, a.display_name AS "whoName", t.status
         FROM task t LEFT JOIN actor a ON a.id = t.assignee_id
        WHERE ${TEAM} AND t.status IN ('todo','doing','review') AND t.due_date BETWEEN ${TODAY} - 14 AND ${SUNDAY}
        ORDER BY t.due_date, t.id LIMIT 6`),
    query<TeamWork["done"][number]>(
      `SELECT t.id, t.title, to_char(t.completed_at AT TIME ZONE 'Asia/Seoul', 'YYYY-MM-DD') AS at, t.assignee_id AS who, a.display_name AS "whoName"
         FROM task t LEFT JOIN actor a ON a.id = t.assignee_id
        WHERE ${TEAM} AND t.status = 'done' AND t.completed_at IS NOT NULL
        ORDER BY t.completed_at DESC LIMIT 5`),
  ]);
  const nowOf = new Map<number, TeamMember["now"]>();
  for (const r of nowRows) { const xs = nowOf.get(r.aid) ?? []; xs.push({ id: r.id, title: r.title, status: r.status }); nowOf.set(r.aid, xs); }
  const iv = intro?.value ?? {};
  const pv = prof?.value ?? {};
  const slogan = str(iv.slogan, 60);
  return {
    intro: {
      slogan: slogan || DEFAULT_INTRO.slogan, line: slogan ? str(iv.line, 80) : DEFAULT_INTRO.line,
      does: Array.isArray(iv.does) ? lines(iv.does, 6) : DEFAULT_INTRO.does,
      ways: Array.isArray(iv.ways) ? lines(iv.ways, 6) : DEFAULT_INTRO.ways,
    },
    goals: goals.map((g) => ({ id: g.id, title: g.title, period: g.period, progress: g.progress === null ? null : Math.round(Number(g.progress)) })),
    events,
    work: {
      doing: 0, review: 0, todo: 0, late: 0, dueWeek: 0, doneMonth: 0, ...(sums ?? {}),
      areas: areas.filter((a) => a.todo + a.doing + a.review + a.doneMonth > 0), due, done,
    },
    members: people.map((p) => ({ ...p, now: nowOf.get(p.id) ?? [], profile: pv[String(p.id)] ? cleanProfile(pv[String(p.id)]) : EMPTY })),
    canLead: isLeadUser(s) && !viaClaude(s),
    meId: s.id,
    readOnly: viaClaude(s),
    hidden: isLeadUser(s) ? all.filter((p) => hiddenIds.has(p.id)).map((p) => ({ id: p.id, name: p.name })) : [],
  };
}

const nums = (v: unknown): number[] => (Array.isArray(v) ? v.map(Number).filter((n) => Number.isInteger(n) && n > 0) : []);

/**
 * 「사람 정하기」(팀장 · 관리자) — 보일 사람 · 순서, 그리고 여러 사람 소개를 한 번에.
 * body: { order: id[], hidden: id[], profiles?: { id, profile }[] } — 소개의 사진은 안 보내면 있던 것을 둔다.
 */
export async function setSetup(s: SessionUser, body: unknown): Promise<void> {
  if (viaClaude(s)) throw new TeamError("팀 소개는 화면에서 고칩니다.", 403);
  if (!isLeadUser(s)) throw new TeamError("사람 정하기는 팀장 · 관리자가 합니다.", 403);
  const o = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const order = Array.from(new Set(nums(o.order))).slice(0, 200), hidden = Array.from(new Set(nums(o.hidden))).slice(0, 200);
  const ids = [...order, ...hidden];
  const live = await query<{ id: number }>(`SELECT id FROM actor WHERE type = 'human' AND is_active AND id = ANY($1::int[])`, [ids]);
  if (live.length !== new Set(ids).size) throw new TeamError("없는 사람이 섞여 있습니다.");
  const list = Array.isArray(o.profiles) ? o.profiles.slice(0, 50) : [];
  const patch: Record<string, TeamProfile> = {};
  if (list.length) {
    const cur = (await queryOne<{ value: Record<string, unknown> }>(`SELECT value FROM config WHERE key = $1`, [PROFILES]))?.value ?? {};
    for (const it of list) {
      const x = (it && typeof it === "object" ? it : {}) as Record<string, unknown>;
      const id = Number(x.id);
      if (!ids.includes(id)) throw new TeamError("소개할 사람이 목록에 없습니다.");
      const raw = (x.profile && typeof x.profile === "object" ? x.profile : {}) as Record<string, unknown>;
      const prev = cur[String(id)] ? cleanProfile(cur[String(id)]) : EMPTY;
      patch[String(id)] = cleanProfile({ ...raw, photo: typeof raw.photo === "string" ? raw.photo : prev.photo });
    }
  }
  await query(
    `INSERT INTO config (key, value, updated_by, updated_at) VALUES ($1, $2::jsonb, $3, now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()`,
    [LAYOUT, JSON.stringify({ order, hidden }), s.id]);
  if (Object.keys(patch).length) {
    await query(
      `INSERT INTO config (key, value, updated_by, updated_at) VALUES ($1, $2::jsonb, $3, now())
       ON CONFLICT (key) DO UPDATE SET value = config.value || EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()`,
      [PROFILES, JSON.stringify(patch), s.id]);
  }
}

export async function setIntro(s: SessionUser, body: unknown): Promise<TeamIntro> {
  if (viaClaude(s)) throw new TeamError("팀 소개는 화면에서 고칩니다.", 403);
  if (!isLeadUser(s)) throw new TeamError("슬로건은 팀장 · 관리자가 고칩니다.", 403);
  const o = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const intro = { slogan: str(o.slogan, 60), line: str(o.line, 80), does: lines(o.does, 6), ways: lines(o.ways, 6) };
  await query(
    `INSERT INTO config (key, value, updated_by, updated_at) VALUES ($1, $2::jsonb, $3, now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()`,
    [INTRO, JSON.stringify(intro), s.id]);
  return intro;
}

export async function setProfile(s: SessionUser, body: unknown): Promise<TeamProfile> {
  if (viaClaude(s)) throw new TeamError("팀 소개는 화면에서 고칩니다.", 403);
  const o = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const id = Number(o.id);
  if (!Number.isInteger(id) || id <= 0) throw new TeamError("누구의 소개인지 모릅니다.");
  if (id !== s.id && !isLeadUser(s)) throw new TeamError("내 소개만 고칠 수 있습니다.", 403);
  const ok = await queryOne(`SELECT 1 FROM actor WHERE id = $1 AND type = 'human' AND is_active`, [id]);
  if (!ok) throw new TeamError("없는 사람입니다.", 404);
  const raw = (o.profile && typeof o.profile === "object" ? o.profile : {}) as Record<string, unknown>;
  if (typeof raw.photo === "string" && raw.photo && (raw.photo.length > PHOTO_MAX || !PHOTO.test(raw.photo))) throw new TeamError("사진은 150KB 안의 JPG · PNG · WebP 만 됩니다.");
  const p = cleanProfile(raw);
  await query(
    `INSERT INTO config (key, value, updated_by, updated_at) VALUES ($1, jsonb_build_object($2::text, $3::jsonb), $4, now())
     ON CONFLICT (key) DO UPDATE SET value = config.value || EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()`,
    [PROFILES, String(id), JSON.stringify(p), s.id]);
  return p;
}
