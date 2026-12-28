// 아침 관제 알림 — 매일 09:00(서울). 월요일엔 주간 요약, 평일엔 업무일지 빈 날 알림도(lib/work/team-digest.ts).
// 월간 보고 마감 · 회의 정리 · 상담 연락일 알림도 여기서 돈다 (2026-10 관제 패널 · `lib/work/control-watch.ts`).
// 호출 인증은 `goal-snapshot` 과 같다: CRON_SECRET 이 있으면 그것만, 없으면 Vercel 내부 헤더.
// POST 는 팀장이 손으로 한 번 돌려 볼 때다(같은 키라 두 번 돌려도 알림은 한 번).
import { NextResponse } from "next/server";
import { getSession } from "@/lib/core/auth";
import { jsonError } from "@/lib/core/api";
import { hasLead } from "@/lib/core/types";
import { runControlWatch } from "@/lib/work/control-watch";
import { remindNoLog, runWeeklyDigest } from "@/lib/work/team-digest";
import { pushMorningDue } from "@/lib/activity/push";
import { kstToday } from "@/lib/core/time";
import { runDailyMonthlyReportReminders } from "@/lib/report/monthly";
import { runDailyMeetingCleanup } from "@/lib/meeting";
import { runDailyConsultReminders } from "@/lib/insight/consult";
import { markCronRun, watchCollector, watchCrons } from "@/lib/core/ops-alert";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function isCronCaller(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (secret) return request.headers.get("authorization") === `Bearer ${secret}`;
  return request.headers.get("x-vercel-cron") === "1";
}

export async function GET(request: Request) {
  try {
    if (!isCronCaller(request)) {
      return NextResponse.json({ error: "인증되지 않은 호출입니다." }, { status: 401 });
    }
    // 2026-12-28 전체 점검 — 한 가지가 실패해도 나머지는 돌고, **실패는 삼키지 않고 모아서 알린다**(전에는 조용히 null).
    const fails: string[] = [];
    const step = async <T,>(name: string, fn: () => Promise<T>): Promise<T | null> => {
      try { return await fn(); }
      catch (e) { const m = e instanceof Error ? e.message : String(e); fails.push(`${name}: ${m}`); console.error(`[team-watch] ${name} 실패: ${m}`); return null; }
    };
    const watch = await step("관제 알림", runControlWatch);
    // 2026-11 — 월요일이면 주간 요약, 평일이면 어제 업무일지 빈 사람 알림(lib/work/team-digest.ts)
    const weekly = await step("주간 요약", () => runWeeklyDigest(kstToday()));
    const nolog = await step("업무일지 알림", () => remindNoLog(kstToday()));
    // 데스크톱 알림(0041) — 하루 한 번, 예약 호출일 때만(팀장이 손으로 돌리는 POST 는 다시 안 보낸다)
    const pushed = (await step("데스크톱 알림", () => pushMorningDue(kstToday()))) ?? 0;
    // 2026-12 점검 — 월간 보고 마감 알림 · 끝내지 않은 회의 정리 · 상담 연락일 알림(모두 두 번 돌려도 한 번만)
    const report = await step("월간 보고 알림", runDailyMonthlyReportReminders);
    const meetings = await step("회의 정리", runDailyMeetingCleanup);
    const consults = await step("상담 연락일 알림", runDailyConsultReminders);
    // 새벽 일들이 제대로 됐는지 아침에 한 번 본다 — 플랫폼 수집(04:00) · 목표 스냅샷(00:10) · 플랫폼 갱신(04:20)
    const collectorHours = await watchCollector();
    const missed = await watchCrons(["goal-snapshot", "platform-refresh"]);
    await markCronRun("team-watch", fails);
    return NextResponse.json({ ...(watch ?? {}), pushed, weekly, nolog, report, meetings, consults, collectorHours, missed, failed: fails }, { status: fails.length ? 500 : 200 });
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request) {
  try {
    const session = getSession();
    if (!session || !hasLead(session.role)) {
      return NextResponse.json({ error: "팀장만 돌릴 수 있습니다." }, { status: 403 });
    }
    // { day: "YYYY-MM-DD" } — 그 날 아침인 것처럼 주간 요약 · 일지 알림을 돌린다(놓친 날 다시 보내기 · 점검)
    const p = await request.json().catch(() => ({}));
    const today = typeof p.day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(p.day) ? p.day : kstToday();
    return NextResponse.json({ ...(await runControlWatch()), weekly: await runWeeklyDigest(today), nolog: await remindNoLog(today) });
  } catch (error) {
    return jsonError(error);
  }
}
