// 월간 · 주간 보고(개인) — 서버 쪽 (0042_monthly_report.sql · 0058_weekly_report.sql).
//
// ── 기간 ────────────────────────────────────────────────────────────
//   · 월간 `YYYY-MM` · 주간 `WYYYY-MM-DD`(그 주 월요일). 같은 표 · 같은 길을 쓴다.
//
// ── 누가 무엇을 ─────────────────────────────────────────────────────
//   · 쓰는 사람: 초안(AI) · 고치기 · 내기 · 되돌리기 — **자기 것만**
//   · 팀장 · 관리자: 낸 것만 읽고, 확인 · 한 줄 코멘트를 남긴다(글은 못 고친다) · 마감일 · 알림 보내기
//
// ── AI 초안에 보내는 것 ─────────────────────────────────────────────
// **쓰는 사람이 「AI 초안」을 눌렀을 때만**, 그 사람의 그 기간 것만 보낸다:
// 내 기록(본문 · 카테고리 · 날짜) · 내가 끝낸 업무(제목, 함께 맡은 것 포함) · 들어간 회의 이름.
// 첨부 파일 · 남의 것은 보내지 않는다. 숫자는 서버가 세고, AI 는 글로만 옮긴다.
//
// ── 마감 · 알림 ─────────────────────────────────────────────────────
// 월간 보고 마감은 「다음 달 N일」(기본 3일, config `monthly_report_due_day`). 팀장이 바꾼다.
// 마감 전날 · 당일 아침에 안 낸 사람에게 알림(runDailyMonthlyReportReminders) · 팀장 「알림 보내기」.
import { query, queryOne } from "../core/db";
import { createNotification } from "../activity/inbox";
import { notify } from "../activity/push";
import { hasLead } from "../core/types";

export class MonthlyError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}
export interface MonthlyReport {
  id: number; actorId: number; name: string; month: string; body: string; status: "draft" | "submitted";
  aiAt: string | null; submittedAt: string | null; leadReadAt: string | null; leadReadBy: string | null;
  leadComment: string | null; updatedAt: string;
}

// ── 기간 ─────────────────────────────────────────────────────────
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const WEEK = /^W(\d{4}-\d{2}-\d{2})$/;
const addDays = (iso: string, n: number) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const dow = (iso: string) => new Date(`${iso}T00:00:00Z`).getUTCDay();
const WD = ["일", "월", "화", "수", "목", "금", "토"];
const md = (iso: string) => `${Number(iso.slice(5, 7))}월 ${Number(iso.slice(8, 10))}일(${WD[dow(iso)]})`;
export const kstDay = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(new Date());

/** 월간(YYYY-MM) 또는 주간(WYYYY-MM-DD, 월요일) */
export function checkPeriod(p: unknown): string {
  const s = String(p ?? "");
  if (MONTH.test(s)) return s;
  const w = WEEK.exec(s);
  if (w && !Number.isNaN(Date.parse(`${w[1]}T00:00:00Z`)) && addDays(w[1], 0) === w[1] && dow(w[1]) === 1) return s;
  throw new MonthlyError("기간이 올바르지 않습니다(YYYY-MM 또는 그 주 월요일).");
}
export const isWeek = (p: string) => p.startsWith("W");
/** 그 기간의 첫날 · 다음 기간 첫날(끝 제외) */
export function rangeOf(p: string): { from: string; to: string } {
  if (isWeek(p)) { const from = p.slice(1); return { from, to: addDays(from, 7) }; }
  const y = Number(p.slice(0, 4)), m = Number(p.slice(5, 7));
  const n = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10);
  return { from: `${p}-01`, to: n };
}
/** 「12월」 · 「12월 14일 주」 */
export function periodName(p: string): string {
  if (isWeek(p)) return `${Number(p.slice(6, 8))}월 ${Number(p.slice(9, 11))}일 주`;
  return `${Number(p.slice(5))}월`;
}
const kindName = (p: string) => (isWeek(p) ? "주간" : "월간");

const COLS = `r.id, r.actor_id, a.display_name AS name, r.month, r.body, r.status, r.ai_at::text, r.submitted_at::text,
  r.lead_read_at::text, lr.display_name AS lead_read_by, r.lead_comment, r.updated_at::text`;
type Row = { id: number; actor_id: number; name: string; month: string; body: string; status: "draft" | "submitted";
  ai_at: string | null; submitted_at: string | null; lead_read_at: string | null; lead_read_by: string | null;
  lead_comment: string | null; updated_at: string };
const toReport = (r: Row): MonthlyReport => ({
  id: r.id, actorId: r.actor_id, name: r.name, month: r.month, body: r.body, status: r.status, aiAt: r.ai_at,
  submittedAt: r.submitted_at, leadReadAt: r.lead_read_at, leadReadBy: r.lead_read_by, leadComment: r.lead_comment, updatedAt: r.updated_at,
});
const FROM = `FROM monthly_report r JOIN actor a ON a.id = r.actor_id LEFT JOIN actor lr ON lr.id = r.lead_read_by`;

export async function getMine(actorId: number, month: string): Promise<MonthlyReport | null> {
  const r = await queryOne<Row>(`SELECT ${COLS} ${FROM} WHERE r.actor_id = $1 AND r.month = $2`, [actorId, month]);
  return r ? toReport(r) : null;
}

/** 그 기간에 **낸** 보고만(팀 보고의 「팀원 월간 보고」 탭이 쓴다). 쓰는 중인 것은 안 보인다 */
export async function listSubmitted(month: string): Promise<MonthlyReport[]> {
  const rows = await query<Row>(`SELECT ${COLS} ${FROM} WHERE r.month = $1 AND r.status = 'submitted' ORDER BY r.submitted_at`, [month]);
  return rows.map(toReport);
}

export async function saveBody(actorId: number, month: string, raw: unknown): Promise<MonthlyReport> {
  const body = String(raw ?? "").slice(0, 20000);
  await query(
    `INSERT INTO monthly_report (actor_id, month, body) VALUES ($1, $2, $3)
     ON CONFLICT (actor_id, month) DO UPDATE SET body = EXCLUDED.body, updated_at = now()`, [actorId, month, body]);
  return (await getMine(actorId, month))!;
}

/** 팀장 · 관리자(본인 빼고) */
async function leadIds(except: number): Promise<number[]> {
  const leads = await query<{ id: number; role: string; admin_grant: boolean | null }>(
    `SELECT a.id, ac.role, (to_jsonb(ac) ->> 'admin_grant')::boolean AS admin_grant
       FROM actor a JOIN account ac ON ac.actor_id = a.id WHERE a.is_active AND a.type = 'human'`);
  return leads.filter((l) => l.id !== except && (hasLead(l.role) || l.admin_grant)).map((l) => l.id);
}

export async function submit(actorId: number, name: string, month: string): Promise<MonthlyReport> {
  const cur = await getMine(actorId, month);
  if (!cur || !cur.body.trim()) throw new MonthlyError("보고가 비었습니다. 쓰고 나서 내세요.");
  // 다시 낼 때는 지난 확인 · 코멘트를 지운다 — 고친 글에 옛 코멘트가 붙어 있으면 새 글을 읽은 것처럼 보인다
  await query(`UPDATE monthly_report SET status = 'submitted', submitted_at = now(), lead_read_at = NULL, lead_read_by = NULL,
                  lead_comment = NULL, updated_at = now()
                WHERE id = $1`, [cur.id]);
  // 팀장 · 관리자 알림함에 — 「보고 확인 요청」
  for (const id of await leadIds(actorId)) {
    await createNotification({ userId: id, type: "approval", refType: "monthly_report", refId: cur.id,
      snippet: `${name} · ${periodName(month)} ${kindName(month)} 보고를 냈습니다`, actorId, dedupeKey: `monthly:${cur.id}:${Date.now()}` }).catch(() => {});
  }
  return (await getMine(actorId, month))!;
}

/** 회수 — 팀장이 이미 확인한 보고면 확인한 팀장에게 알린다(고쳐서 다시 낼 것을 알 수 있게) */
export async function withdraw(actorId: number, name: string, month: string): Promise<MonthlyReport> {
  const cur = await getMine(actorId, month);
  if (!cur) throw new MonthlyError("보고가 없습니다.", 404);
  if (cur.status !== "submitted") return cur;
  const reader = cur.leadReadAt
    ? await queryOne<{ id: number | null }>(`SELECT lead_read_by AS id FROM monthly_report WHERE id = $1`, [cur.id]) : null;
  await query(`UPDATE monthly_report SET status = 'draft', submitted_at = NULL, updated_at = now() WHERE id = $1`, [cur.id]);
  if (reader?.id) {
    await createNotification({ userId: reader.id, type: "system", refType: "monthly_report", refId: cur.id, actorId,
      snippet: `${name} · 확인한 ${periodName(month)} ${kindName(month)} 보고를 고치려고 회수했습니다`, dedupeKey: `monthly-withdraw:${cur.id}:${Date.now()}` }).catch(() => {});
  }
  return (await getMine(actorId, month))!;
}

/** 팀장 — 확인 · 한 줄 코멘트. 낸 보고에만. 쓴 사람 알림함에 「답글」로 간다 */
export async function leadReview(reportId: number, lead: { id: number; name: string }, rawComment: unknown): Promise<MonthlyReport> {
  const r = await queryOne<Row>(`SELECT ${COLS} ${FROM} WHERE r.id = $1 AND r.status = 'submitted'`, [reportId]);
  if (!r) throw new MonthlyError("낸 보고를 찾을 수 없습니다.", 404);
  const comment = rawComment === undefined ? r.lead_comment : (String(rawComment ?? "").trim().slice(0, 500) || null);
  await query(`UPDATE monthly_report SET lead_read_by = $2, lead_read_at = now(), lead_comment = $3 WHERE id = $1`, [reportId, lead.id, comment]);
  await createNotification({ userId: r.actor_id, type: "reply", refType: "monthly_report", refId: reportId,
    snippet: `${lead.name} · ${periodName(r.month)} 보고 확인${comment ? ` — ${comment}` : ""}`, actorId: lead.id, bundle: true }).catch(() => {});
  return toReport((await queryOne<Row>(`SELECT ${COLS} ${FROM} WHERE r.id = $1`, [reportId]))!);
}

/** 내가 맡은 업무 — 주담당이거나 함께 맡은 사람(task_member) */
const MINE = (t: string, who: string) =>
  `(${t}.assignee_id = ${who} OR EXISTS (SELECT 1 FROM task_member tm WHERE tm.task_id = ${t}.id AND tm.actor_id = ${who} AND tm.is_active))`;

/** 그 기간의 내 사실 — AI 초안 재료 */
export async function facts(actorId: number, period: string) {
  const { from, to } = rangeOf(period);
  const logs = await query<{ day: string; body: string; cat: string | null }>(
    `SELECT w.logged_on::text AS day, w.body, c.name AS cat FROM work_log w LEFT JOIN work_log_category c ON c.id = w.category_id
      WHERE w.owner_actor_id = $1 AND w.is_active AND w.logged_on >= $2::date AND w.logged_on < $3::date
      ORDER BY w.logged_on, w.id LIMIT 300`, [actorId, from, to]);
  // 끝낸 업무도 카테고리(영역)를 붙인다 — 화면의 재료 묶음 · 초안의 `## 카테고리` 와 같은 이름(2026-12-18)
  const done = await query<{ title: string; cat: string | null }>(
    `SELECT t.title, ar.name AS cat FROM task t LEFT JOIN area ar ON ar.id = t.area_id
      WHERE t.is_active AND ${MINE("t", "$1")} AND t.status = 'done'
        AND (t.completed_at AT TIME ZONE 'Asia/Seoul')::date >= $2::date
        AND (t.completed_at AT TIME ZONE 'Asia/Seoul')::date < $3::date
      ORDER BY t.completed_at LIMIT 100`, [actorId, from, to]);
  const meetings = await query<{ title: string }>(
    `SELECT DISTINCT m.title FROM meeting m JOIN meeting_attendee x ON x.meeting_id = m.id AND x.actor_id = $1
      WHERE m.is_active AND (m.started_at AT TIME ZONE 'Asia/Seoul')::date >= $2::date
        AND (m.started_at AT TIME ZONE 'Asia/Seoul')::date < $3::date LIMIT 30`, [actorId, from, to]);
  return { period, from, to: addDays(to, -1), logs, done: done.map((d) => ({ title: d.title, cat: d.cat ?? "기타" })), meetings: meetings.map((m) => m.title) };
}

const RULES = (unit: "달" | "주") => `절대 규칙:
- 주어진 사실(JSON)에 없는 일 · 수치 · 성과 · 평가를 만들지 않는다. 부풀리지 않는다.
- 개수는 JSON 의 값을 그대로 쓴다. 비슷한 기록은 한 줄로 묶어도 되지만 없는 내용을 더하지 않는다.
- 한국어, 짧은 문장. 마크다운 제목(## 로 시작)은 이 순서로 쓴다:
  ## 요약 → 카테고리마다 ## <카테고리 이름> → ## 회의 → ## 다음 ${unit}에 이어서 할 것
- 카테고리 제목은 JSON 의 cat 값을 글자 그대로 쓴다(없으면 「기타」). 기록(logs)과 끝낸 업무(done)를 같은 카테고리 아래에 함께 둔다.
- 카테고리 아래 줄은 「- 」로 시작하고, 끝낸 업무 줄은 제목을 그대로 쓰고 끝에 「 (완료)」를 붙인다.
- 「다음 ${unit}에 이어서 할 것」은 기록에서 「진행 중 · 다음에 · 이어서」처럼 끝나지 않은 것으로 읽히는 것만. 없으면 「없음」.
- 해당 사실이 없는 칸은 「없음」 한 줄.`;
const SYSTEM_MONTH = `당신은 「AI 로봇 플랫폼팀」 팀원 한 사람의 월간 업무 보고 초안을 쓰는 보조입니다. 읽는 사람은 팀장입니다.\n\n${RULES("달")}`;
const SYSTEM_WEEK = `당신은 「AI 로봇 플랫폼팀」 팀원 한 사람의 주간 업무 보고 초안을 쓰는 보조입니다. 읽는 사람은 팀장입니다.\n\n${RULES("주")}`;
export const systemOf = (period: string) => (isWeek(period) ? SYSTEM_WEEK : SYSTEM_MONTH);

export const draftHeader = (name: string, p: string) => isWeek(p)
  ? `# ${name} · ${Number(p.slice(1, 5))}년 ${periodName(p)} 업무 보고\n\n`
  : `# ${name} · ${Number(p.slice(0, 4))}년 ${Number(p.slice(5))}월 업무 보고\n\n`;
export const draftUser = (name: string, p: string, f: Awaited<ReturnType<typeof facts>>) =>
  `사람: ${name}\n기간: ${f.from} ~ ${f.to} (${kindName(p)})\n\n사실(JSON):\n${JSON.stringify(f)}\n\n위 사실만으로 ${kindName(p)} 보고 초안을 쓰세요.`;

/** AI 초안을 만들어도 되는가 — 낸 보고는 못 덮고, 재료가 없으면 만들지 않는다. 사실을 돌려준다 */
export async function draftReady(actorId: number, period: string) {
  const cur = await getMine(actorId, period);
  if (cur?.status === "submitted") throw new MonthlyError("이미 낸 보고입니다. 되돌린 뒤에 초안을 다시 만드세요.", 409);
  const f = await facts(actorId, period);
  const unit = isWeek(period) ? "이번 주" : "이 달";
  if (!f.logs.length && !f.done.length) throw new MonthlyError(`${unit}에는 내 기록도 끝낸 업무도 없습니다 — 초안을 만들 재료가 없습니다.`);
  return f;
}

/** 흘려 쓴 초안을 저장한다 — 그사이 냈으면 덮지 않는다 */
export async function saveDraft(actorId: number, month: string, body: string): Promise<MonthlyReport | null> {
  const cur = await getMine(actorId, month);
  if (cur?.status === "submitted") return null;
  await saveBody(actorId, month, body);
  await query(`UPDATE monthly_report SET ai_at = now() WHERE actor_id = $1 AND month = $2`, [actorId, month]);
  return getMine(actorId, month);
}

/**
 * 팀장 화면 「팀원 보고 확인」 — 팀원 전부의 그 기간 상태(2026-10 리디자인).
 *   submitted · read(확인함) · writing(쓰는 중) · none(미작성)
 * 쓰는 중인 글은 **본문을 내주지 않는다**(쓰는 중에는 나만 본다 — 0042 규칙).
 */
export interface TeamRow { actorId: number; name: string; state: "none" | "writing" | "submitted" | "read"; report: MonthlyReport | null }
export async function teamStatus(month: string, leadId: number): Promise<TeamRow[]> {
  // 쓰는 사람만 — 팀장 · 관리자는 받는 사람이라 뺀다(자동 알림과 같은 기준. 전에는 넣어서 「미작성」 수와 「알림 보내기」가 대표 · 관리자에게도 갔다, 2026-12-18)
  const people = (await query<{ id: number; name: string; role: string; admin_grant: boolean | null }>(
    `SELECT a.id, a.display_name AS name, ac.role, (to_jsonb(ac) ->> 'admin_grant')::boolean AS admin_grant
       FROM actor a JOIN account ac ON ac.actor_id = a.id
      WHERE a.is_active AND a.type = 'human' AND a.id <> $1 ORDER BY a.id`, [leadId])).filter((p) => !hasLead(p.role) && !p.admin_grant);
  const rows = await query<Row>(`SELECT ${COLS} ${FROM} WHERE r.month = $1`, [month]);
  const by = new Map(rows.map((r) => [r.actor_id, toReport(r)]));
  return people.map((p) => {
    const r = by.get(p.id) ?? null;
    if (!r || (r.status === "draft" && !r.body.trim())) return { actorId: p.id, name: p.name, state: "none", report: null };
    if (r.status === "draft") return { actorId: p.id, name: p.name, state: "writing", report: { ...r, body: "" } };
    return { actorId: p.id, name: p.name, state: r.leadReadAt ? "read" : "submitted", report: r };
  });
}

// ── 마감 · 알림 ─────────────────────────────────────────────────
export const DUE_KEY = "monthly_report_due_day";
export const DUE_DEFAULT = 3;
/** 월간 보고 마감 — 「다음 달 N일」의 N(1~15) */
export async function dueDay(): Promise<number> {
  const r = await queryOne<{ value: unknown }>(`SELECT value FROM config WHERE key = $1`, [DUE_KEY]).catch(() => null);
  const n = Number(r?.value);
  return Number.isInteger(n) && n >= 1 && n <= 15 ? n : DUE_DEFAULT;
}
export async function setDueDay(raw: unknown, by: number): Promise<number> {
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1 || n > 15) throw new MonthlyError("마감일은 다음 달 1일부터 15일 사이로 고르세요.");
  await query(`INSERT INTO config (key, value, updated_by, updated_at) VALUES ($1, $2::jsonb, $3, now())
               ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()`,
    [DUE_KEY, JSON.stringify(n), by]);
  return n;
}
/** 그 달 보고의 마감일(YYYY-MM-DD) */
export const dueDateOf = (month: string, day: number) => {
  const nx = rangeOf(month).to;   // 다음 달 1일
  return `${nx.slice(0, 8)}${String(day).padStart(2, "0")}`;
};
/**
 * 월간 보고 화면을 주소에 달 없이 열 때의 기본 달 — 지난달 마감(다음 달 N일)이 아직 안 지났고
 * 지난달 보고를 안 냈으면 지난달(전에는 늘 이번 달이라, 마감 독촉을 받고 들어가면 빈 새 달이 떴다, 2026-12-18).
 * actorId 가 없으면(팀장 「팀원 보고」) 마감 전이면 지난달.
 */
export async function defaultReportMonth(actorId: number | null, today = kstDay()): Promise<string> {
  const thisM = today.slice(0, 7);
  const d = new Date(`${thisM}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() - 1);
  const prevM = d.toISOString().slice(0, 7);
  if (today > dueDateOf(prevM, await dueDay())) return thisM;
  if (actorId == null) return prevM;
  const r = await queryOne<{ status: string }>(`SELECT status FROM monthly_report WHERE actor_id = $1 AND month = $2`, [actorId, prevM]);
  return r?.status === "submitted" ? thisM : prevM;
}
export async function dueOf(month: string): Promise<{ day: number; date: string }> {
  const day = await dueDay();
  return { day, date: dueDateOf(month, day) };
}

/** 알림을 걸 보고 번호 — 쓰던 것이 있으면 그 보고로(누르면 바로 열린다). 빈 줄은 만들지 않는다(성과 카드에 「쓰는 중」으로 보인다) */
async function rowId(actorId: number, period: string): Promise<number | null> {
  return (await queryOne<{ id: number }>(`SELECT id FROM monthly_report WHERE actor_id = $1 AND month = $2`, [actorId, period]))?.id ?? null;
}

/** 안 낸 사람에게 알림함 + 기기 알림. dedupe 로 같은 날 같은 사람에게 두 번 가지 않는다 */
async function remindPeople(period: string, ids: number[], snippet: string, key: string, from: number | null): Promise<number> {
  let sent = 0;
  const pushed: number[] = [];
  for (const id of ids) {
    const refId = await rowId(id, period);
    const r = await createNotification({ userId: id, type: "system", refType: "monthly_report", refId, actorId: from,
      snippet, dedupeKey: `${key}:${id}` }).catch(() => "skipped" as const);
    if (r === "created") { sent++; pushed.push(id); }
  }
  if (pushed.length) await notify(pushed, "due", { title: `${kindName(period)} 보고`, body: snippet, url: `/v3/report?m=${period}`, tag: `report-${period}` }).catch(() => 0);
  return sent;
}

/** 팀장 「알림 보내기」 — 그 기간 보고를 아직 안 낸 사람 전부에게(하루 한 번) */
export async function remindNow(period: string, lead: { id: number; name: string }): Promise<{ sent: number; missing: number }> {
  const rows = await teamStatus(period, lead.id);
  const miss = rows.filter((r) => r.state === "none" || r.state === "writing").map((r) => r.actorId);
  const due = isWeek(period) ? null : await dueOf(period);
  const snippet = `${lead.name} · ${periodName(period)} ${kindName(period)} 보고를 기다립니다${due ? ` — 마감 ${md(due.date)}` : ""}`;
  const sent = await remindPeople(period, miss, snippet, `report-remind:${period}:${kstDay()}`, lead.id);
  return { sent, missing: miss.length };
}

/**
 * 매일 아침(09:00 서울) — 월간 보고 마감 **전날 · 당일**에 아직 안 낸 팀원에게 알림.
 * 팀장 · 관리자는 쓰는 사람이 아니라 받는 사람이라 빼고, 마감 당일에는 팀장에게 「미제출 n명」을 한 번 알린다.
 * 하루에 여러 번 돌아도 같은 알림은 한 번만 만든다(dedupeKey).
 */
export async function runDailyMonthlyReportReminders(today = kstDay()): Promise<{ month: string | null; due: string | null; missing: number; sent: number }> {
  const day = await dueDay();
  const thisM = today.slice(0, 7);
  const prevM = (() => { const d = new Date(`${thisM}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() - 1); return d.toISOString().slice(0, 7); })();
  for (const month of [prevM, thisM]) {
    const due = dueDateOf(month, day);
    if (today !== due && today !== addDays(due, -1)) continue;
    const people = await query<{ id: number; name: string; role: string; admin_grant: boolean | null }>(
      `SELECT a.id, a.display_name AS name, ac.role, (to_jsonb(ac) ->> 'admin_grant')::boolean AS admin_grant
         FROM actor a JOIN account ac ON ac.actor_id = a.id WHERE a.is_active AND a.type = 'human' ORDER BY a.id`);
    const done = new Set((await query<{ actor_id: number }>(
      `SELECT actor_id FROM monthly_report WHERE month = $1 AND status = 'submitted'`, [month])).map((r) => r.actor_id));
    const writers = people.filter((p) => !hasLead(p.role) && !p.admin_grant);
    const miss = writers.filter((p) => !done.has(p.id));
    const when = today === due ? "오늘이 마감입니다" : `내일(${md(due)})이 마감입니다`;
    let sent = await remindPeople(month, miss.map((p) => p.id), `${periodName(month)} 월간 보고 — ${when}. 아직 내지 않았습니다`, `report-due:${month}:${today}`, null);
    if (today === due && miss.length) {
      for (const l of people.filter((p) => hasLead(p.role) || p.admin_grant)) {
        const r = await createNotification({ userId: l.id, type: "system", refType: "monthly_report", refId: null, actorId: null,
          snippet: `${periodName(month)} 월간 보고 마감 — 아직 안 낸 사람 ${miss.length}명: ${miss.map((p) => p.name).join(" · ")}`,
          dedupeKey: `report-due-lead:${month}:${l.id}` }).catch(() => "skipped" as const);
        if (r === "created") sent++;
      }
    }
    return { month, due, missing: miss.length, sent };
  }
  return { month: null, due: null, missing: 0, sent: 0 };
}
