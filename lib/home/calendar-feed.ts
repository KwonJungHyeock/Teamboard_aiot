// 달력 앱 연결 — 구독 주소(.ics) (0062, 2026-12 점검).
//
// 구글 · 아이폰 달력은 우리 앱에 로그인할 수 없다. 그래서 주소 안에 그 사람만의 비밀 열쇠를 넣는다.
//   · 열쇠는 `tbc_` + 무작위 32바이트. DB 에는 sha256 만 남는다 — 주소는 만들 때 한 번만 보인다
//   · 「새 주소 만들기」를 누르면 예전 주소는 바로 끊긴다. 「연결 끊기」는 revoked_at 을 찍는다
//   · 계정이 비활성이면 주소도 끊긴다
// 담는 것: 팀 일정(그 사람이 볼 수 있는 것) · 그 사람이 맡은(함께하는) 업무의 기한뿐.
// **고객상담 · 고객 정보는 담지 않는다** — 달력 앱은 우리 권한 규칙 밖에서 내용을 보관 · 공유한다.
import { createHash, randomBytes } from "node:crypto";
import { query, queryOne } from "../core/db";

const hash = (raw: string) => createHash("sha256").update(raw).digest("hex");
export const FEED_PATH = "/api/ics";

export interface FeedStatus { connected: boolean; createdAt: string | null; lastUsedAt: string | null }

export async function feedStatus(actorId: number): Promise<FeedStatus> {
  const r = await queryOne<{ created_at: string; last_used_at: string | null }>(
    `SELECT created_at::text, last_used_at::text FROM calendar_feed WHERE actor_id = $1 AND revoked_at IS NULL`, [actorId]);
  return { connected: !!r, createdAt: r?.created_at ?? null, lastUsedAt: r?.last_used_at ?? null };
}

/** 새 주소 — 예전 주소는 끊고 새 열쇠를 만든다. 돌려주는 열쇠는 이번 한 번만 있다 */
export async function regenerateFeed(actorId: number): Promise<string> {
  await query(`UPDATE calendar_feed SET revoked_at = now() WHERE actor_id = $1 AND revoked_at IS NULL`, [actorId]);
  const token = `tbc_${randomBytes(32).toString("base64url")}`;
  await query(`INSERT INTO calendar_feed (actor_id, token_hash) VALUES ($1, $2)`, [actorId, hash(token)]);
  return token;
}

export async function revokeFeed(actorId: number): Promise<void> {
  await query(`UPDATE calendar_feed SET revoked_at = now() WHERE actor_id = $1 AND revoked_at IS NULL`, [actorId]);
}

// ── iCalendar 만들기 (RFC 5545) ─────────────────────────────────────
const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
/** 75바이트에서 접는다(한글은 3바이트 — 글자 중간에서 끊지 않게 글자 단위로 센다) */
function fold(line: string): string {
  const out: string[] = [];
  let cur = "", bytes = 0;
  for (const ch of Array.from(line)) {
    const b = Buffer.byteLength(ch);
    if (bytes + b > (out.length ? 74 : 75)) { out.push(cur); cur = ""; bytes = 0; }
    cur += ch; bytes += b;
  }
  out.push(cur);
  return out.join("\r\n ");
}
const utc = (iso: string) => new Date(iso).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const ymd = (d: string) => d.replace(/-/g, "");
const nextDay = (d: string) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + 1); return x.toISOString().slice(0, 10); };

/** 열쇠로 그 사람의 달력을 만든다. 열쇠가 틀리거나 끊겼으면 null */
export async function buildFeed(rawToken: string, origin: string): Promise<string | null> {
  const token = rawToken.replace(/\.ics$/i, "");
  if (!/^tbc_[A-Za-z0-9_-]{20,}$/.test(token)) return null;
  const owner = await queryOne<{ id: number; actor_id: number }>(
    `SELECT f.id, f.actor_id FROM calendar_feed f JOIN actor a ON a.id = f.actor_id AND a.is_active
      WHERE f.token_hash = $1 AND f.revoked_at IS NULL`, [hash(token)]);
  if (!owner) return null;
  await query(`UPDATE calendar_feed SET last_used_at = now() WHERE id = $1`, [owner.id]).catch(() => {});
  const me = owner.actor_id;

  const events = await query<{ id: number; title: string; start_at: string; end_at: string; all_day: boolean; s_date: string; e_date: string; is_meeting: boolean }>(
    `SELECT e.id, e.title, e.start_at::text, e.end_at::text, e.is_meeting,
            ((e.start_at AT TIME ZONE 'Asia/Seoul')::time = '00:00' AND (e.end_at AT TIME ZONE 'Asia/Seoul')::time = '00:00') AS all_day,
            to_char(e.start_at AT TIME ZONE 'Asia/Seoul', 'YYYY-MM-DD') AS s_date,
            to_char(GREATEST(e.start_at, e.end_at - interval '1 second') AT TIME ZONE 'Asia/Seoul', 'YYYY-MM-DD') AS e_date
       FROM event e
      WHERE e.is_active AND e.end_at > now() - interval '60 days' AND e.start_at < now() + interval '400 days'
        AND (e.is_team OR e.created_by = $1
             OR EXISTS (SELECT 1 FROM event_participant p WHERE p.event_id = e.id AND p.actor_id = $1 AND p.is_active))
      ORDER BY e.start_at LIMIT 2000`, [me]);
  const tasks = await query<{ id: number; title: string; due: string }>(
    `SELECT t.id, t.title, t.due_date::text AS due
       FROM task t
      WHERE t.is_active AND t.parent_task_id IS NULL AND t.status IN ('todo', 'doing', 'review')
        AND t.due_date IS NOT NULL AND t.due_date > (now() AT TIME ZONE 'Asia/Seoul')::date - 60
        AND (t.assignee_id = $1 OR EXISTS (SELECT 1 FROM task_member m WHERE m.task_id = t.id AND m.actor_id = $1 AND m.is_active))
        AND (t.visibility = 'team' OR t.created_by = $1 OR t.assignee_id = $1)
      ORDER BY t.due_date LIMIT 2000`, [me]);

  const stamp = utc(new Date().toISOString());
  const L: string[] = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//teamboard//calendar feed//KO", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    "X-WR-CALNAME:팀보드 — 팀 일정 · 내 기한", "X-WR-TIMEZONE:Asia/Seoul", "REFRESH-INTERVAL;VALUE=DURATION:PT1H", "X-PUBLISHED-TTL:PT1H",
  ];
  for (const e of events) {
    L.push("BEGIN:VEVENT", `UID:event-${e.id}@teamboard`, `DTSTAMP:${stamp}`);
    if (e.all_day) L.push(`DTSTART;VALUE=DATE:${ymd(e.s_date)}`, `DTEND;VALUE=DATE:${ymd(nextDay(e.e_date))}`);
    else L.push(`DTSTART:${utc(e.start_at.replace(" ", "T").replace(/([+-]\d\d)$/, "$1:00"))}`, `DTEND:${utc(e.end_at.replace(" ", "T").replace(/([+-]\d\d)$/, "$1:00"))}`);
    L.push(`SUMMARY:${esc(e.is_meeting ? `[회의] ${e.title}` : e.title)}`, `URL:${origin}/v3/calendar`, "END:VEVENT");
  }
  for (const t of tasks) {
    L.push("BEGIN:VEVENT", `UID:task-${t.id}@teamboard`, `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${ymd(t.due)}`, `DTEND;VALUE=DATE:${ymd(nextDay(t.due))}`,
      `SUMMARY:${esc(`[기한] ${t.title}`)}`, `URL:${origin}/v3/my?task=${t.id}`, "TRANSP:TRANSPARENT", "END:VEVENT");
  }
  L.push("END:VCALENDAR");
  return L.map(fold).join("\r\n") + "\r\n";
}
