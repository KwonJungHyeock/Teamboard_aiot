// 팀 소개 — 슬로건 한 줄 + 사람마다 직급 · 직책 · 파트 · 업무 범위 (2026-12-16 대표).
// 이름 · 사람 목록은 actor 에서 읽고, 소개 글은 config 두 칸에 둔다(코드 · 저장소에는 이름을 싣지 않는다).
//   team_intro    — { slogan, line }            팀장 · 관리자만 고친다
//   team_profiles — { [actorId]: TeamProfile }  본인 또는 팀장 · 관리자. 한 사람 몫만 합쳐 쓴다(동시에 고쳐도 남의 칸을 덮지 않는다)
//   team_layout   — { order: actorId[], hidden: actorId[] }  팀장 · 관리자. 보일 사람 · 순서(「사람 정하기」 — 붙여넣기로 한 번에)
//   숨긴 사람은 카드 · 별자리 · 숫자 어디에도 세지 않는다.
// Claude 를 거친 세션은 읽기만 한다.
import { query, queryOne } from "@/lib/db";
import { viaClaude } from "@/lib/claude-guard";
import { isLeadUser } from "@/lib/task-permission";
import type { SessionUser } from "@/lib/types";

export class TeamError extends Error { constructor(msg: string, public status = 400) { super(msg); } }

/** photo — 브라우저에서 줄인 사진(data URL, 480×600 안팎 · 150KB 안). 저장소가 아니라 DB(config)에 둔다 */
export interface TeamProfile { rank: string; title: string; part: string; scope: string[]; photo: string }
export interface TeamIntro { slogan: string; line: string }
export interface TeamMember {
  id: number; name: string; role: string | null; profile: TeamProfile;
  /** 지금 맡은 팀 업무(시작 전 · 진행 · 검토) · 최근 7일 완료 */
  open: number; done7: number;
  /** 주마다 푼 문제(완료, 주담당 기준) — 12주 */
  weeks: number[];
  /** 지금 맡은 팀 업무 둘 — 진행 · 검토 먼저, 그다음 기한 가까운 순(2026-12-17). 누구에게 물을지 보이게 */
  now: { id: number; title: string; status: string }[];
}
export interface TeamView {
  intro: TeamIntro; members: TeamMember[]; canLead: boolean; meId: number; readOnly: boolean;
  /** 팀이 푼 문제(완료한 팀 업무) — 12주, 옛 주 → 이번 주 */
  weeks: number[];
  /** 같은 업무를 함께 한 두 사람(주담당 + 함께하는 사람, 최근 180일) */
  links: { a: number; b: number; n: number }[];
  /** 둘 이상이 함께 한 업무 수(최근 180일) */
  shared: number;
  /** 팀장 · 관리자에게만 — 숨긴 사람(「사람 정하기」에서 다시 보이게) */
  hidden: { id: number; name: string }[];
}
/** 슬로건을 아직 안 정했을 때 — `*낱말*` 은 강조 */
export const DEFAULT_INTRO: TeamIntro = { slogan: "Come *grow* with us", line: "문제를 푸는 만큼, 함께 자랍니다" };
const WEEKS = 12;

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
    query<{ id: number; name: string; role: string | null; open: number; done7: number }>(
      `SELECT a.id, a.display_name AS name, ac.role,
              (SELECT count(*)::int FROM task t WHERE t.assignee_id = a.id AND t.is_active AND t.visibility = 'team'
                 AND t.parent_task_id IS NULL AND t.status IN ('todo','doing','review')) AS open,
              (SELECT count(*)::int FROM task t WHERE t.assignee_id = a.id AND t.is_active AND t.visibility = 'team'
                 AND t.parent_task_id IS NULL AND t.status = 'done' AND t.completed_at >= now() - interval '7 days') AS done7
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
  // 팀 업무만(공개 · 살아 있음 · 위 업무). 주는 KST 월요일부터
  const TEAM = `t.is_active AND t.visibility = 'team' AND t.parent_task_id IS NULL`;
  const [done, pairs, shared, nowRows] = await Promise.all([
    query<{ id: number | null; ago: number; n: number }>(
      `WITH w AS (SELECT date_trunc('week', now() AT TIME ZONE 'Asia/Seoul')::date AS ws)
       SELECT t.assignee_id AS id, ((w.ws - date_trunc('week', t.completed_at AT TIME ZONE 'Asia/Seoul')::date) / 7)::int AS ago, count(*)::int AS n
         FROM task t, w
        WHERE ${TEAM} AND t.status = 'done' AND t.completed_at IS NOT NULL
          AND (t.completed_at AT TIME ZONE 'Asia/Seoul')::date >= w.ws - ${(WEEKS - 1) * 7}
        GROUP BY 1, 2`),
    query<{ a: number; b: number; n: number }>(
      `WITH p AS (
         SELECT t.id AS tid, t.assignee_id AS aid FROM task t
          WHERE ${TEAM} AND t.status NOT IN ('dropped','proposed') AND t.assignee_id IS NOT NULL AND t.created_at >= now() - interval '180 days'
         UNION
         SELECT t.id, m.actor_id FROM task t JOIN task_member m ON m.task_id = t.id AND m.is_active
          WHERE ${TEAM} AND t.status NOT IN ('dropped','proposed') AND t.created_at >= now() - interval '180 days')
       SELECT x.aid AS a, y.aid AS b, count(*)::int AS n FROM p x JOIN p y ON x.tid = y.tid AND x.aid < y.aid GROUP BY 1, 2`),
    // 보이는 사람이 둘 이상 붙은 업무
    queryOne<{ n: number }>(
      `WITH p AS (
         SELECT t.id AS tid, t.assignee_id AS aid FROM task t
          WHERE ${TEAM} AND t.status NOT IN ('dropped','proposed') AND t.assignee_id = ANY($1::int[]) AND t.created_at >= now() - interval '180 days'
         UNION
         SELECT t.id, m.actor_id FROM task t JOIN task_member m ON m.task_id = t.id AND m.is_active AND m.actor_id = ANY($1::int[])
          WHERE ${TEAM} AND t.status NOT IN ('dropped','proposed') AND t.created_at >= now() - interval '180 days')
       SELECT count(*)::int AS n FROM (SELECT tid FROM p GROUP BY tid HAVING count(*) >= 2) x`, [visible]),
    query<{ aid: number; id: number; title: string; status: string }>(
      `SELECT x.aid, x.id, x.title, x.status FROM (
         SELECT t.assignee_id AS aid, t.id, t.title, t.status,
                row_number() OVER (PARTITION BY t.assignee_id
                  ORDER BY CASE t.status WHEN 'doing' THEN 0 WHEN 'review' THEN 1 ELSE 2 END, t.due_date NULLS LAST, t.id DESC) AS k
           FROM task t
          WHERE ${TEAM} AND t.status IN ('todo','doing','review') AND t.assignee_id = ANY($1::int[])) x
        WHERE x.k <= 2 ORDER BY x.aid, x.k`, [visible]),
  ]);
  const nowOf = new Map<number, TeamMember["now"]>();
  for (const r of nowRows) { const xs = nowOf.get(r.aid) ?? []; xs.push({ id: r.id, title: r.title, status: r.status }); nowOf.set(r.aid, xs); }
  const ids = new Set(people.map((p) => p.id));
  const teamWeeks = Array<number>(WEEKS).fill(0);
  const byPerson = new Map<number, number[]>();
  for (const r of done) {
    if (r.ago < 0 || r.ago >= WEEKS) continue;
    if (r.id === null || !ids.has(r.id)) continue;
    teamWeeks[WEEKS - 1 - r.ago] += r.n;
    const xs = byPerson.get(r.id) ?? Array<number>(WEEKS).fill(0);
    xs[WEEKS - 1 - r.ago] += r.n; byPerson.set(r.id, xs);
  }
  const iv = intro?.value ?? {};
  const pv = prof?.value ?? {};
  const slogan = str(iv.slogan, 60);
  return {
    intro: slogan ? { slogan, line: str(iv.line, 80) } : DEFAULT_INTRO,
    weeks: teamWeeks,
    links: pairs.filter((x) => ids.has(x.a) && ids.has(x.b)),
    shared: shared?.n ?? 0,
    members: people.map((p) => ({ ...p, weeks: byPerson.get(p.id) ?? Array<number>(WEEKS).fill(0), now: nowOf.get(p.id) ?? [], profile: pv[String(p.id)] ? cleanProfile(pv[String(p.id)]) : EMPTY })),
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
  const intro = { slogan: str(o.slogan, 60), line: str(o.line, 80) };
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
