// 플랫폼 현황 (0054) — 서버 규칙 한 곳.
//   받기: 플랫폼 쪽 수집기가 「수집 키」로 보낸다. 관리자는 화면에서 묶음 파일을 올릴 수도 있다
//   보기: 로그인한 사람 모두. 이메일은 관리자만 전체로 보고, 나머지는 가린다
//   Claude 를 거친 세션은 고객 목록을 못 본다(개인정보)
//   내려받기: 양식은 따로 정한다 — 아직 없다
import { createHash, randomBytes } from "node:crypto";
import { query, queryOne, withTx } from "../core/db";
import { viaClaude } from "../ai/claude-guard";
import { isAdmin, type SessionUser } from "../core/types";
import { REGIONS, type Region } from "./kr-region";
import { logAccess } from "../core/access-log";
import { emailHash } from "./pf-hash";
import {
  DEFAULT_INTERNAL, classScore, customerDaily, internalReason, isInternal, maskEmail, personalRuleHit, seoulDate, summarize, userScore,
  type PfActivity, type PfBundle, type PfClass, type PfDay, type PfInternal, type PfKit, type PfPass, type PfUser,
} from "./words";

export class PfError extends Error { constructor(msg: string, public status = 400) { super(msg); } }

export const MAX_BUNDLE_BYTES = 40 * 1024 * 1024;   // 풀었을 때
const KEY_CONFIG = "platform_ingest_key";
const sha = (v: string) => createHash("sha256").update(v).digest("hex");

// ── 수집 키 ────────────────────────────────────────────────────────
interface KeyRow { hash: string; prefix: string; createdAt: string; createdBy: number; lastUsedAt: string | null }
async function keyRow(): Promise<KeyRow | null> {
  const r = await queryOne<{ value: KeyRow }>(`SELECT value FROM config WHERE key = $1`, [KEY_CONFIG]);
  return r?.value?.hash ? r.value : null;
}
export async function keyStatus(): Promise<{ prefix: string; createdAt: string; lastUsedAt: string | null } | null> {
  const k = await keyRow();
  return k ? { prefix: k.prefix, createdAt: k.createdAt, lastUsedAt: k.lastUsedAt } : null;
}
/** 새 수집 키 — 돌려주는 값은 이번 한 번만 보인다. 예전 키는 바로 끊긴다 */
export async function makeKey(s: SessionUser): Promise<string> {
  if (!isAdmin(s) || viaClaude(s)) throw new PfError("수집 키는 관리자가 화면에서 만듭니다.", 403);
  const key = `pfk_${randomBytes(32).toString("base64url")}`;
  const row: KeyRow = { hash: sha(key), prefix: key.slice(0, 9), createdAt: new Date().toISOString(), createdBy: s.id, lastUsedAt: null };
  await query(`INSERT INTO config (key, value) VALUES ($1, $2::jsonb) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
    [KEY_CONFIG, JSON.stringify(row)]);
  return key;
}
/** 수집기가 보낸 키가 맞는가 — 맞으면 마지막 사용 시각을 찍는다 */
export async function keyOk(raw: string): Promise<boolean> {
  if (!/^pfk_[A-Za-z0-9_-]{20,}$/.test(raw)) return false;
  const k = await keyRow();
  if (!k || k.hash !== sha(raw)) return false;
  await query(`UPDATE config SET value = jsonb_set(value, '{lastUsedAt}', to_jsonb($2::text)) WHERE key = $1`,
    [KEY_CONFIG, new Date().toISOString()]);
  return true;
}

// ── 묶음 검사 ──────────────────────────────────────────────────────
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : Number(v) || 0);
const str = (v: unknown, max = 300) => (v === null || v === undefined ? "" : String(v)).slice(0, max);
const when = (v: unknown) => (typeof v === "string" && Number.isFinite(Date.parse(v)) ? v : null);
const arr = (v: unknown, name: string): unknown[] => {
  if (!Array.isArray(v)) throw new PfError(`묶음에 ${name} 목록이 없습니다.`);
  return v;
};
const obj = (v: unknown) => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});

export function readBundle(raw: unknown): PfBundle {
  const b = obj(raw);
  if (b.v !== 1) throw new PfError("묶음 형식(v1)이 아닙니다. 수집 SQL 이 최신인지 확인하세요.");
  const takenAt = when(b.takenAt);
  if (!takenAt) throw new PfError("묶음에 수집 시각(takenAt)이 없습니다.");
  if (Date.parse(takenAt) > Date.now() + 10 * 60_000) throw new PfError("수집 시각이 미래입니다. 서버 시계를 확인하세요.");
  const users: PfUser[] = arr(b.users, "users").map((x) => {
    const u = obj(x);
    return {
      id: num(u.id), name: str(u.name, 100), email: str(u.email, 200), school: str(u.school, 200),
      accountType: str(u.accountType, 40), schoolLevel: str(u.schoolLevel, 40), orgType: str(u.orgType, 40), staff: u.staff === true,
      createdAt: when(u.createdAt) ?? takenAt, activatedAt: when(u.activatedAt), suspendedAt: when(u.suspendedAt), deletedAt: when(u.deletedAt),
      marketing: u.marketing === true, lastLoginAt: when(u.lastLoginAt), logins30: num(u.logins30), loginsAll: num(u.loginsAll),
      loginMethods: Array.isArray(u.loginMethods) ? u.loginMethods.map((m) => str(m, 20)).filter(Boolean) : [],
      s7: num(u.s7), s14: num(u.s14), s30: num(u.s30), sAll: num(u.sAll), lastSessionAt: when(u.lastSessionAt), classes: num(u.classes),
    };
  });
  const passes: PfPass[] = arr(b.passes, "passes").map((x) => {
    const p = obj(x);
    return {
      id: num(p.id), userId: num(p.userId), kitId: num(p.kitId), plan: str(p.plan, 100), kind: str(p.kind, 20), source: str(p.source, 40),
      isActive: p.isActive !== false, grantedAt: when(p.grantedAt), startsAt: when(p.startsAt), expiresAt: when(p.expiresAt),
      activateBy: when(p.activateBy), durationDays: p.durationDays == null ? null : num(p.durationDays),
      capacity: p.capacity == null ? null : num(p.capacity), endReason: str(p.endReason, 100),
    };
  });
  const classes: PfClass[] = arr(b.classes, "classes").map((x) => {
    const c = obj(x);
    return {
      id: num(c.id), teacherId: num(c.teacherId), kitId: num(c.kitId), name: str(c.name, 200), school: str(c.school, 200),
      capacity: c.capacity == null ? null : num(c.capacity), createdAt: when(c.createdAt) ?? takenAt, archivedAt: when(c.archivedAt),
      lastActivityAt: when(c.lastActivityAt), s7: num(c.s7), s14: num(c.s14), s30: num(c.s30), sAll: num(c.sAll),
      lastSessionAt: when(c.lastSessionAt), chSel: num(c.chSel), chDone: num(c.chDone),
    };
  });
  const kits: PfKit[] = arr(b.kits, "kits").map((x) => {
    const k = obj(x);
    return {
      id: num(k.id), name: str(k.name, 200), category: str(k.category, 100), status: str(k.status, 40), published: k.published === true,
      s7: num(k.s7), s30: num(k.s30), sAll: num(k.sAll), teachers30: num(k.teachers30),
    };
  });
  const daily: PfDay[] = arr(b.daily, "daily").flatMap((x) => {
    const d = obj(x);
    if (typeof d.d !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(d.d)) return [];
    return [{ d: d.d, signups: num(d.signups), active: num(d.active), logins: num(d.logins), sessions: num(d.sessions),
      teachers: num(d.teachers), minutes: num(d.minutes), passes: num(d.passes) }];
  });
  // 사람별 날짜 활동(수집 v1.1) — 없으면 null(옛 수집기)
  const activity: PfActivity[] | null = Array.isArray(b.activity)
    ? (b.activity as unknown[]).slice(0, 500_000).flatMap((x) => {
        const a = obj(x);
        if (typeof a.d !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(a.d)) return [];
        const u = num(a.u);
        if (!Number.isInteger(u) || u <= 0) return [];
        return [{ d: a.d, u, logins: num(a.logins), sessions: num(a.sessions), minutes: num(a.minutes) }];
      })
    : null;
  for (const [name, list] of [["users", users], ["passes", passes], ["classes", classes], ["kits", kits]] as const)
    if (list.some((r) => !Number.isInteger(r.id) || r.id <= 0)) throw new PfError(`${name} 에 번호(id)가 없는 줄이 있습니다.`);
  const inq = obj(b.inquiries), q = obj(b.quality);
  return {
    v: 1, takenAt, db: str(b.db, 60), users, passes, classes, kits, daily, activity,
    inquiries: { total: num(inq.total), open: num(inq.open) },
    quality: { openSessions: num(q.openSessions), longSessions: num(q.longSessions), medianMinutes: q.medianMinutes == null ? null : num(q.medianMinutes) },
  };
}

// ── 학교 지역(관리자가 직접 정함) ───────────────────────────────────
// 학교 이름으로 시도를 못 읽는 곳만 관리자가 고른다. 학교 이름 → 시도. 저장소가 아니라 DB 설정에만 둔다
const REGION_CONFIG = "platform_school_regions";
export async function getRegions(): Promise<Record<string, Region>> {
  const r = await queryOne<{ value: Record<string, unknown> }>(`SELECT value FROM config WHERE key = $1`, [REGION_CONFIG]);
  const out: Record<string, Region> = {};
  for (const [k, v] of Object.entries(r?.value ?? {})) if (typeof v === "string" && (REGIONS as readonly string[]).includes(v)) out[k] = v as Region;
  return out;
}
/** 관리자 — { school, region } 하나를 정하거나, region 이 비면 지운다(다시 이름으로 읽음) */
export async function setRegion(s: SessionUser, body: unknown): Promise<Record<string, Region>> {
  if (!isAdmin(s) || viaClaude(s)) throw new PfError("학교 지역은 관리자가 정합니다.", 403);
  const b = obj(body);
  const school = String(b.school ?? "").trim().slice(0, 80);
  if (!school) throw new PfError("학교 이름이 없습니다.");
  const region = b.region == null || b.region === "" ? null : String(b.region);
  if (region !== null && !(REGIONS as readonly string[]).includes(region)) throw new PfError("시도 이름이 이상합니다.");
  const cur = await getRegions();
  if (region) cur[school] = region as Region; else delete cur[school];
  if (Object.keys(cur).length > 3000) throw new PfError("정한 학교가 너무 많습니다.");
  await query(`INSERT INTO config (key, value) VALUES ($1, $2::jsonb) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`, [REGION_CONFIG, JSON.stringify(cur)]);
  return cur;
}

// ── 내부 계정 설정 ─────────────────────────────────────────────────
const INTERNAL_CONFIG = "platform_internal";
export async function getInternal(): Promise<PfInternal> {
  const r = await queryOne<{ value: Partial<PfInternal> }>(`SELECT value FROM config WHERE key = $1`, [INTERNAL_CONFIG]);
  const v = r?.value;
  if (!v) return DEFAULT_INTERNAL;
  const arr = <T,>(x: unknown): T[] => (Array.isArray(x) ? (x as T[]) : []);
  return { domains: arr(v.domains), ids: arr(v.ids), schools: arr(v.schools), names: arr(v.names), prefixes: arr(v.prefixes), keepIds: arr(v.keepIds), emails: arr(v.emails),
    ...(typeof v.changedAt === "string" ? { changedAt: v.changedAt } : {}) };
}
/** 저장한 「한눈에 숫자」가 어느 내부 계정 기준으로 센 것인지 — 같은 기준끼리만 견준다 */
const cfgStamp = (c: PfInternal) => (c.changedAt ? Date.parse(c.changedAt) : 0);
/** 기준 표시가 없던 설정(이 기능 전에 저장한 것) — 처음 볼 때 한 번 지금을 기준으로 찍는다 */
async function ensureStamp(): Promise<PfInternal> {
  const cur = await getInternal();
  if (cur.changedAt) return cur;
  const row = await queryOne<{ key: string }>(`SELECT key FROM config WHERE key = $1`, [INTERNAL_CONFIG]);
  if (!row) return cur;
  const next = { ...cur, changedAt: new Date().toISOString() };
  // 동시에 두 번 찍지 않게 — 아직 없을 때만
  const done = await query(`UPDATE config SET value = value || jsonb_build_object('changedAt', $2::text) WHERE key = $1 AND NOT (value ? 'changedAt') RETURNING key`,
    [INTERNAL_CONFIG, next.changedAt]);
  if (!done.length) return getInternal();
  await restampLatest(next);
  return next;
}
/** 내부 계정을 바꾸면 가장 최근 수집의 숫자를 새 기준으로 다시 센다 — 오늘이 비교의 시작점 */
async function restampLatest(cfg: PfInternal) {
  const latest = await queryOne<{ id: number; taken_at: string }>(`SELECT id, taken_at::text FROM pf_import ORDER BY taken_at DESC, id DESC LIMIT 1`);
  if (!latest) return;
  const [users, passes, classes, daily, activity] = await Promise.all([
    query<{ data: PfUser }>(`SELECT data FROM pf_user ORDER BY id`).then((r) => r.map((x) => x.data)),
    query<{ data: PfPass }>(`SELECT data FROM pf_pass ORDER BY id`).then((r) => r.map((x) => x.data)),
    query<{ data: PfClass }>(`SELECT data FROM pf_class ORDER BY id`).then((r) => r.map((x) => x.data)),
    query<{ data: PfDay }>(`SELECT data FROM pf_daily ORDER BY d`).then((r) => r.map((x) => x.data)),
    query<PfActivity>(`SELECT to_char(d, 'YYYY-MM-DD') AS d, user_id AS u, logins, sessions, minutes FROM pf_activity`),
  ]);
  const now = Date.parse(latest.taken_at);
  const totals = { ...summarize({ users, passes, classes, daily: customerDaily(daily, users, passes, cfg, activity.length ? activity : null) }, cfg, now), cfgAt: cfgStamp(cfg) };
  await query(`UPDATE pf_import SET totals = $2::jsonb WHERE id = $1`, [latest.id, JSON.stringify(totals)]);
}
/** 관리자 — 도메인 목록을 통째로 바꾸거나, 한 사람을 넣고 뺀다 */
export async function setInternal(s: SessionUser, body: unknown): Promise<PfInternal> {
  if (!isAdmin(s) || viaClaude(s)) throw new PfError("내부 계정은 관리자가 정합니다.", 403);
  const b = obj(body), cur = await getInternal();
  let { domains, ids } = cur;
  let keepIds = cur.keepIds ?? [];
  const list = (x: unknown, max: number) => Array.from(new Set((x as unknown[]).map((v) => String(v).trim().slice(0, 60)).filter(Boolean))).slice(0, max);
  if (Array.isArray(b.domains)) {
    domains = Array.from(new Set(b.domains.map((d) => String(d).trim().toLowerCase().replace(/^@/, ""))
      .filter((d) => /^[a-z0-9.-]+\.[a-z]{2,}$/.test(d)))).slice(0, 30);
  }
  const schools = Array.isArray(b.schools) ? list(b.schools, 30) : cur.schools ?? [];
  const names = Array.isArray(b.names) ? list(b.names, 100) : cur.names ?? [];
  const prefixes = Array.isArray(b.prefixes) ? list(b.prefixes, 20) : cur.prefixes ?? [];
  // 직원 · 테스트 계정 이메일 — 정확히 그 주소만. 저장소가 아니라 DB 설정에만 둔다
  const emails = Array.isArray(b.emails)
    ? Array.from(new Set(b.emails.map((e) => String(e).trim().toLowerCase()).filter((e) => /^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/.test(e) && e.length <= 200))).slice(0, 300)
    : cur.emails ?? [];
  if (b.id !== undefined) {
    const id = Number(b.id);
    if (!Number.isInteger(id) || id <= 0) throw new PfError("고객 번호가 이상합니다.");
    // 내부로: 직접 표시 + 예외에서 뺌 / 고객으로: 직접 표시에서 빼고, 규칙에 걸리면 예외로
    if (b.internal === true) { ids = Array.from(new Set([...ids, id])); keepIds = keepIds.filter((x) => x !== id); }
    // keep: false — 「제외 계정」 목록에서 지우기만(규칙에 걸리면 다시 내부로 본다). 기본은 「회원으로 되돌리기」(예외로 둔다)
    else if (b.keep === false) ids = ids.filter((x) => x !== id);
    else { ids = ids.filter((x) => x !== id); keepIds = Array.from(new Set([...keepIds, id])); }
  }
  const next: PfInternal = { domains, ids: ids.slice(0, 500), schools, names, prefixes, keepIds: keepIds.slice(0, 500), emails, changedAt: new Date().toISOString() };
  await query(`INSERT INTO config (key, value) VALUES ($1, $2::jsonb) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
    [INTERNAL_CONFIG, JSON.stringify(next)]);
  await restampLatest(next);
  return next;
}

/** 묶음 받기 — 거울 표 넷은 통째로 갈아 끼우고, 날짜별 숫자 · 활성지수는 쌓는다 */
export async function ingest(b: PfBundle, source: "collector" | "upload", by: number | null) {
  const latest = await queryOne<{ taken_at: string }>(`SELECT taken_at::text FROM pf_import ORDER BY taken_at DESC, id DESC LIMIT 1`);
  if (latest && Date.parse(b.takenAt) < Date.parse(latest.taken_at) - 60_000)
    throw new PfError("이미 받은 것보다 오래된 데이터입니다. 최신 묶음을 보내세요.", 409);
  const now = Date.parse(b.takenAt);
  const day = seoulDate(now);
  const scores = [
    ...b.classes.map((c) => ({ k: "c", r: c.id, s: classScore(c, now) })),
    ...b.users.map((u) => ({ k: "u", r: u.id, s: userScore(u, now) })),
  ];
  const internal = await getInternal();
  // 저장하는 「한눈에 숫자」도 고객만 — 날짜별 숫자에서 내부 계정을 뺀 것으로 센다
  const totals = { ...summarize({ ...b, daily: customerDaily(b.daily, b.users, b.passes, internal, b.activity ?? null) }, internal, now), cfgAt: cfgStamp(internal) };
  const counts = { users: b.users.length, passes: b.passes.length, classes: b.classes.length, kits: b.kits.length, daily: b.daily.length, activity: b.activity?.length ?? 0 };
  // 탈퇴 회원은 개인정보를 남기지 않는다(2026-12-17 개인정보 점검) — 숫자(가입일 · 수업 수)와 내부 계정 여부만 둔다.
  //   숫자는 위에서 원래 자료로 이미 셌다. 플랫폼 원본은 그대로(이쪽 사본만 줄인다).
  // 탈퇴한 선생님의 클래스 이름 · 학교도 남기지 않는다(숫자 · 키트는 둔다)
  const goneIds = new Set(b.users.filter((u) => u.deletedAt).map((u) => u.id));
  const storedClasses = b.classes.map((c) => (goneIds.has(c.teacherId) ? { ...c, name: "", school: "" } : c));
  // 남는 회원은 이름 · 이메일을 둔다(2026-12-22 대표 결정 — 팀원이 누구인지 알아보도록. 12-17 의 「빼기」를 되돌림).
  //   업무관리 DB 가 해외에 있으니 개인정보 처리방침의 국외 이전 항목에 적혀 있어야 한다. 탈퇴 회원은 그대로 지운다.
  const stored = b.users.map((u): PfUser => (u.deletedAt
    ? { ...u, name: "", email: "", school: "", gone: isInternal(u, internal) ? "internal" : "customer" }
    : { ...u, dom: u.email.split("@")[1]?.trim().toLowerCase() || undefined, eh: emailHash(u.email) || undefined, np: personalRuleHit(u, internal) ?? undefined }));
  const id = await withTx(async (q) => {
    await q(`DELETE FROM pf_user`); await q(`DELETE FROM pf_pass`); await q(`DELETE FROM pf_class`); await q(`DELETE FROM pf_kit`);
    await q(`INSERT INTO pf_user (id, data) SELECT (e->>'id')::int, e FROM jsonb_array_elements($1::jsonb) e`, [JSON.stringify(stored)]);
    await q(`INSERT INTO pf_pass (id, user_id, data) SELECT (e->>'id')::int, (e->>'userId')::int, e FROM jsonb_array_elements($1::jsonb) e`, [JSON.stringify(b.passes)]);
    await q(`INSERT INTO pf_class (id, teacher_id, data) SELECT (e->>'id')::int, (e->>'teacherId')::int, e FROM jsonb_array_elements($1::jsonb) e`, [JSON.stringify(storedClasses)]);
    await q(`INSERT INTO pf_kit (id, data) SELECT (e->>'id')::int, e FROM jsonb_array_elements($1::jsonb) e`, [JSON.stringify(b.kits)]);
    await q(`INSERT INTO pf_daily (d, data) SELECT (e->>'d')::date, e FROM jsonb_array_elements($1::jsonb) e
             ON CONFLICT (d) DO UPDATE SET data = EXCLUDED.data`, [JSON.stringify(b.daily)]);
    // 사람별 날짜 활동 — 통째로 갈아 끼운다(옛 수집기가 보내면 비워서 「없음」으로 둔다)
    await q(`DELETE FROM pf_activity`);
    if (b.activity?.length)
      await q(`INSERT INTO pf_activity (d, user_id, logins, sessions, minutes)
               SELECT (e->>'d')::date, (e->>'u')::int, (e->>'logins')::int, (e->>'sessions')::int, (e->>'minutes')::int
                 FROM jsonb_array_elements($1::jsonb) e ON CONFLICT (d, user_id) DO NOTHING`, [JSON.stringify(b.activity)]);
    await q(`INSERT INTO pf_score (d, kind, ref_id, score) SELECT $1::date, e->>'k', (e->>'r')::int, (e->>'s')::int FROM jsonb_array_elements($2::jsonb) e
             ON CONFLICT (d, kind, ref_id) DO UPDATE SET score = EXCLUDED.score`, [day, JSON.stringify(scores)]);
    const r = await q<{ id: number }>(
      `INSERT INTO pf_import (taken_at, source, received_by, counts, totals, extra) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [b.takenAt, source, by, JSON.stringify(counts), JSON.stringify(totals), JSON.stringify({ inquiries: b.inquiries, quality: b.quality, db: b.db })]);
    return r[0].id;
  });
  return { id, counts };
}

// ── 보기 ───────────────────────────────────────────────────────────
export interface PfImport { id: number; takenAt: string; source: string; receivedAt: string; receivedBy: string | null; counts: Record<string, number>; totals: Record<string, number> }
export interface PfView {
  latest: (PfImport & { extra: { inquiries?: PfBundle["inquiries"]; quality?: PfBundle["quality"] } }) | null;
  prev: PfImport | null;
  /** 내부 계정 기준을 바꾼 뒤 아직 비교할 수집이 없을 때 — 바꾼 때 */
  baseFrom: string | null;
  imports: PfImport[];
  users: PfUser[]; passes: PfPass[]; classes: PfClass[]; kits: PfKit[]; daily: PfDay[];
  /** 고객만의 날짜별 숫자(내부 계정 제외) — 그래프 · 계산은 이것을 쓴다 */
  dailyCustomer: PfDay[];
  /** 사람별 날짜 활동이 있는가 — 없으면 하루 접속 · 수업 숫자에 내부 계정이 섞여 있다 */
  activityOk: boolean;
  /** 7일쯤 전 활성지수(있으면) — c: 클래스 번호 → 점수, u: 고객 번호 → 점수 */
  prevScore: { c: Record<number, number>; u: Record<number, number> };
  /** 플랫폼 고객 번호 → 이어진 고객상담 번호들 */
  consults: Record<number, { id: number; customer: string; receivedOn: string; status: string }[]>;
  me: { admin: boolean; canConsult: boolean };
  internal: PfInternal;
  key: Awaited<ReturnType<typeof keyStatus>>;
  /** 관리자가 정한 학교 지역(학교 이름 → 시도) */
  regions: Record<string, Region>;
}

export async function getView(s: SessionUser): Promise<PfView> {
  if (viaClaude(s)) throw new PfError("플랫폼 고객 정보는 Claude 연결로 볼 수 없습니다. 화면에서 보세요.", 403);
  const admin = isAdmin(s);
  type ImpRow = { id: number; taken_at: string; source: string; received_at: string; by_name: string | null; counts: Record<string, number>; totals: Record<string, number>; extra: { inquiries?: PfBundle["inquiries"]; quality?: PfBundle["quality"] } };
  const imps = await query<ImpRow>(
    `SELECT i.id, i.taken_at::text, i.source, i.received_at::text, a.display_name AS by_name, i.counts, i.totals, i.extra
       FROM pf_import i LEFT JOIN actor a ON a.id = i.received_by ORDER BY i.taken_at DESC, i.id DESC LIMIT 60`);
  const outImp = (r: ImpRow): PfImport => ({ id: r.id, takenAt: r.taken_at, source: r.source, receivedAt: r.received_at, receivedBy: r.by_name, counts: r.counts, totals: r.totals });
  const latest = imps[0] ? { ...outImp(imps[0]), extra: imps[0].extra ?? {} } : null;
  // 비교 대상 — 같은 내부 계정 기준으로 센 수집 중 6일 넘게 지난 가장 최근(없으면 바로 앞 것).
  // 기준이 바뀐 뒤 아직 수집이 없으면 비교하지 않는다(사람이 빠진 것이 「줄었다」로 보이지 않게)
  const stamp = cfgStamp(await ensureStamp());
  const same = imps.slice(1).filter((r) => (r.totals?.cfgAt ?? 0) === stamp);
  const prevRow = latest ? same.find((r) => Date.parse(latest.takenAt) - Date.parse(r.taken_at) >= 6 * 86_400_000) ?? same[0] : undefined;
  const baseFrom = !prevRow && imps.length > 1 && stamp ? new Date(stamp).toISOString() : null;
  const [users, passes, classes, kits, daily, activity] = await Promise.all([
    query<{ data: PfUser }>(`SELECT data FROM pf_user ORDER BY id`),
    query<{ data: PfPass }>(`SELECT data FROM pf_pass ORDER BY id`),
    query<{ data: PfClass }>(`SELECT data FROM pf_class ORDER BY id`),
    query<{ data: PfKit }>(`SELECT data FROM pf_kit ORDER BY id`),
    query<{ data: PfDay }>(`SELECT data FROM pf_daily ORDER BY d`),
    query<PfActivity>(`SELECT to_char(d, 'YYYY-MM-DD') AS d, user_id AS u, logins, sessions, minutes FROM pf_activity`),
  ]);
  const prevScore: PfView["prevScore"] = { c: {}, u: {} };
  if (latest) {
    const day = seoulDate(latest.takenAt);
    const rows = await query<{ kind: "c" | "u"; ref_id: number; score: number }>(
      `SELECT DISTINCT ON (kind, ref_id) kind, ref_id, score FROM pf_score
        WHERE d <= $1::date - 6 ORDER BY kind, ref_id, d DESC`, [day]);
    for (const r of rows) prevScore[r.kind][r.ref_id] = r.score;
  }
  const us = users.map((r) => r.data);
  const internal = await getInternal();
  // 「직원 이메일」 규칙 — 이메일 원문이 없으니 해시로 맞춘다(규칙을 바꾸면 바로 먹는다)
  const staffHash = new Map((internal.emails ?? []).map((e) => [emailHash(e), e]));
  const emailIds: Record<string, number[]> = {};
  for (const u of us) {
    const e = u.eh ? staffHash.get(u.eh) : (internal.emails ?? []).find((x) => x === u.email.trim().toLowerCase());
    if (!e) continue;
    if (u.eh) u.np = "직원 이메일";
    (emailIds[e] ??= []).push(u.id);
  }
  // 접속기록 — 회원 목록을 받은 사람 · 때 · 곳 · 건수 · 전체 이메일 여부. 실패는 서버 로그에 남기고 화면은 연다
  // 이메일 전체는 팀원부터(뷰어는 가린 값) — 2026-12-22 대표 결정
  const fullEmail = s.role !== "viewer";
  await logAccess(s.id, "view", { n: us.length, full: fullEmail });
  // 고객상담과 잇기 — 연락처(이메일)가 같거나, 고객 이름/기관이 이름 · 학교와 같으면. 뷰어는 상담을 못 본다
  const consults: PfView["consults"] = {};
  const canConsult = s.role !== "viewer";
  if (canConsult && us.length) {
    const cs = await query<{ id: number; customer: string; contact: string; received_on: string; status: string }>(
      `SELECT id, customer, contact, received_on::text, status FROM consult WHERE is_active`);
    const norm = (v: string) => v.replace(/\s+/g, "").toLowerCase();
    // 상담 연락처가 이메일이면 같은 해시로 바꿔 회원과 맞춘다(옛 자료는 원문끼리)
    const csH = cs.map((c) => ({ c, cu: norm(c.customer), co: norm(c.contact), ch: c.contact.includes("@") ? emailHash(c.contact) : "" }));
    for (const u of us) {
      const em = norm(u.email), nm = norm(u.name), sc = norm(u.school);
      const hit = csH.filter(({ cu, co, ch }) =>
        (u.eh && ch === u.eh) || (em && co === em) || (nm.length >= 2 && cu === nm) || (sc.length >= 2 && cu === sc)).map((x) => x.c);
      if (hit.length) consults[u.id] = hit.map((c) => ({ id: c.id, customer: c.customer, receivedOn: c.received_on, status: c.status }));
    }
  }
  const ps = passes.map((r) => r.data), ds = daily.map((r) => r.data);
  // 관리자가 아니면 이메일이 가려져 화면에서 「직원 이메일」 규칙을 못 맞춘다 — 서버가 맞춰서 사람 번호로 바꿔 보낸다.
  // 직원 이메일 목록 자체는 관리자에게만 내려간다.
  const shown: PfInternal = admin ? { ...internal, emailIds } : {
    ...internal, emails: [],
    ids: Array.from(new Set([...internal.ids, ...us.filter((u) => internalReason(u, internal) === "직원 이메일").map((u) => u.id)])),
  };
  return {
    latest, prev: prevRow ? outImp(prevRow) : null, baseFrom, imports: imps.map(outImp),
    users: fullEmail ? us : us.map((u) => ({ ...u, email: maskEmail(u.email) })),
    passes: ps, classes: classes.map((r) => r.data), kits: kits.map((r) => r.data), daily: ds,
    dailyCustomer: customerDaily(ds, us, ps, internal, activity.length ? activity : null), activityOk: activity.length > 0,
    prevScore, consults, me: { admin, canConsult }, key: admin ? await keyStatus() : null, internal: shown, regions: await getRegions(),
  };
}
