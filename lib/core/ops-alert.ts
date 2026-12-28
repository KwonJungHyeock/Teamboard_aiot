// 운영 알림 (2026-12-28 전체 점검) — 자동 실행(크론)이 실패했거나 안 돌았을 때, 플랫폼 수집이 안 왔을 때
// 팀장 · 관리자의 알림 종(시스템)에 한 줄 남긴다. 전에는 실패해도 조용했고 설정 › 오류 기록을 열어야 보였다.
//   · 같은 일은 하루에 한 번만(dedupe_key = `${key}:${KST 날짜}`)
//   · **알림은 덤이다** — 못 남겨도 던지지 않는다. 알림 때문에 원래 일이 깨지면 안 된다
//   · 자동 실행마다 「마지막으로 돈 때」를 config(`cron_run:<이름>`)에 적고, 서로가 서로를 본다
//     (아침 9시 실행이 새벽 실행 둘을, 자정 실행이 아침 실행을) — 아예 안 돈 것도 하루 안에 드러난다
import { query, queryOne } from "./db";
import { recordError } from "./app-error";
import { kstToday } from "./time";

export type CronName = "goal-snapshot" | "team-watch" | "platform-refresh";
const CRON_LABEL: Record<CronName, string> = { "goal-snapshot": "목표 스냅샷(00:10)", "team-watch": "아침 알림(09:00)", "platform-refresh": "플랫폼 갱신(04:20)" };
/** 하루 한 번 도는 일이 이만큼 조용하면 「안 돌았다」 — 예약 시각이 한 시간쯤 밀리는 것은 봐준다 */
const LATE_HOURS = 26;
const say = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** 팀장 · 관리자(관리자 권한을 받은 팀원 포함)에게 시스템 알림 한 줄. 같은 key 는 하루 한 번. 보낸 수를 돌려준다 */
export async function notifyOps(key: string, text: string): Promise<number> {
  try {
    const rows = await query<{ id: number }>(
      `INSERT INTO notification (user_id, type, ref_type, ref_id, snippet, actor_id, dedupe_key)
       SELECT ac.actor_id, 'system', 'system', NULL, $1, NULL, $2
         FROM account ac JOIN actor a ON a.id = ac.actor_id
        WHERE a.is_active AND (ac.role IN ('admin', 'lead') OR (to_jsonb(ac) ->> 'admin_grant')::boolean)
       ON CONFLICT (user_id, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING
       RETURNING id`,
      [text.slice(0, 200), `${key}:${kstToday()}`]);
    return rows.length;
  } catch (e) {
    console.error(`[ops-alert] 알림 못 남김(${key}): ${say(e)}`);
    return 0;
  }
}

/**
 * 자동 실행이 끝났다 — 돈 때 · 성공 여부를 적는다. 실패면 알림 + 오류 기록에도 남긴다.
 * `alert: false` — 실패 알림을 제 규칙으로 따로 내는 일(목표 스냅샷은 연속 2회일 때만)은 적기만 한다.
 */
export async function markCronRun(name: CronName, fails: string[] = [], alert = true): Promise<void> {
  try {
    await query(
      `INSERT INTO config (key, value) VALUES ($1, $2::jsonb)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
      [`cron_run:${name}`, JSON.stringify({ at: new Date().toISOString(), ok: fails.length === 0, note: fails.join(" / ").slice(0, 300) })]);
  } catch (e) { console.error(`[ops-alert] 실행 기록 못 남김(${name}): ${say(e)}`); }
  if (!fails.length || !alert) return;
  await recordError({ source: "api", path: `/api/cron/${name}`, message: fails.join(" / ") });
  await notifyOps(`cron-fail:${name}`, `자동 실행 실패 · ${CRON_LABEL[name]} · ${fails.join(" / ")}`);
}

/** 다른 자동 실행이 제때 돌았는가 — 한 번이라도 돈 적이 있는데 26시간 넘게 조용하면 알린다. 알린 이름들 */
export async function watchCrons(others: CronName[]): Promise<CronName[]> {
  const late: CronName[] = [];
  for (const name of others) {
    try {
      const r = await queryOne<{ value: { at?: string } }>(`SELECT value FROM config WHERE key = $1`, [`cron_run:${name}`]);
      const at = r?.value?.at ? Date.parse(r.value.at) : NaN;
      if (!Number.isFinite(at)) continue; // 아직 한 번도 안 적혔다(이 기능을 올린 첫날) — 기준이 없으니 알리지 않는다
      const hours = Math.floor((Date.now() - at) / 3_600_000);
      if (hours < LATE_HOURS) continue;
      late.push(name);
      await notifyOps(`cron-missed:${name}`, `자동 실행이 안 돌았습니다 · ${CRON_LABEL[name]} · ${hours}시간째`);
    } catch (e) { console.error(`[ops-alert] 실행 확인 못 함(${name}): ${say(e)}`); }
  }
  return late;
}

/** 플랫폼 수집기가 제때 보냈는가 — 수집기가 보낸 적이 있는데 26시간 넘게 안 오면 알린다. 지난 시간(없으면 null) */
export async function watchCollector(): Promise<number | null> {
  try {
    const r = await queryOne<{ hours: string | null }>(
      `SELECT floor(extract(epoch FROM now() - max(taken_at)) / 3600)::text AS hours FROM pf_import WHERE source = 'collector'`);
    if (r?.hours == null) return null; // 수집기가 한 번도 안 보냈다(손으로만 올리는 중) — 알릴 일이 아니다
    const hours = Number(r.hours);
    if (hours >= LATE_HOURS) await notifyOps("collector-late", `플랫폼 수집이 ${hours}시간째 안 왔습니다 · 인사이트 숫자가 그때 기준에 멈춰 있습니다`);
    return hours;
  } catch (e) {
    console.error(`[ops-alert] 수집 확인 못 함: ${say(e)}`);
    return null;
  }
}
