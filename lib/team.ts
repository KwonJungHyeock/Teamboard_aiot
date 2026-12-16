// 팀 소개 — 슬로건 한 줄 + 사람마다 직급 · 직책 · 파트 · 업무 범위 (2026-12-16 대표).
// 이름 · 사람 목록은 actor 에서 읽고, 소개 글은 config 두 칸에 둔다(코드 · 저장소에는 이름을 싣지 않는다).
//   team_intro    — { slogan, line }            팀장 · 관리자만 고친다
//   team_profiles — { [actorId]: TeamProfile }  본인 또는 팀장 · 관리자. 한 사람 몫만 합쳐 쓴다(동시에 고쳐도 남의 칸을 덮지 않는다)
// Claude 를 거친 세션은 읽기만 한다.
import { query, queryOne } from "@/lib/db";
import { viaClaude } from "@/lib/claude-guard";
import { isLeadUser } from "@/lib/task-permission";
import type { SessionUser } from "@/lib/types";

export class TeamError extends Error { constructor(msg: string, public status = 400) { super(msg); } }

export interface TeamProfile { rank: string; title: string; part: string; scope: string[] }
export interface TeamIntro { slogan: string; line: string }
export interface TeamMember {
  id: number; name: string; role: string | null; profile: TeamProfile;
  /** 지금 맡은 팀 업무(시작 전 · 진행 · 검토) · 최근 7일 완료 */
  open: number; done7: number;
}
export interface TeamView { intro: TeamIntro; members: TeamMember[]; canLead: boolean; meId: number; readOnly: boolean }

const INTRO = "team_intro";
const PROFILES = "team_profiles";
const EMPTY: TeamProfile = { rank: "", title: "", part: "", scope: [] };

const str = (v: unknown, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
function cleanProfile(v: unknown): TeamProfile {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const scope = (Array.isArray(o.scope) ? o.scope : []).map((x) => str(x, 40)).filter(Boolean).slice(0, 8);
  return { rank: str(o.rank, 20), title: str(o.title, 30), part: str(o.part, 20), scope };
}

export async function getTeam(s: SessionUser): Promise<TeamView> {
  const [intro, prof, people] = await Promise.all([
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
  ]);
  const iv = intro?.value ?? {};
  const pv = prof?.value ?? {};
  return {
    intro: { slogan: str(iv.slogan, 60), line: str(iv.line, 80) },
    members: people.map((p) => ({ ...p, profile: pv[String(p.id)] ? cleanProfile(pv[String(p.id)]) : EMPTY })),
    canLead: isLeadUser(s) && !viaClaude(s),
    meId: s.id,
    readOnly: viaClaude(s),
  };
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
  const p = cleanProfile(o.profile);
  await query(
    `INSERT INTO config (key, value, updated_by, updated_at) VALUES ($1, jsonb_build_object($2::text, $3::jsonb), $4, now())
     ON CONFLICT (key) DO UPDATE SET value = config.value || EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()`,
    [PROFILES, String(id), JSON.stringify(p), s.id]);
  return p;
}
