// 「팀 보고」 — 팀 월간 · 분기 · 연간 보고 목록 (2026-10-30). 보기는 팀원 모두, 만들기 · 편집은 팀장.
// 팀장은 `?v=members` 로 「팀원 월간 보고」(마감 · 알림 · 제출된 보고 확인)를 본다 — 예전 「내 월간 보고 › 팀원 보고 확인」(2026-12-17 옮김).
import { redirect } from "next/navigation";
import { getLiveSession } from "@/lib/core/auth";
import { hasLead } from "@/lib/core/types";
import { defaultReportMonth, dueOf } from "@/lib/report/monthly";
import TeamReports from "@/components/report/TeamReports";
import ReportView from "@/components/report/ReportView";
import "@/styles/reports.css";
import "@/styles/log.css";
import "@/styles/report.css";

export const dynamic = "force-dynamic";

export default async function V3Reports({ searchParams }: { searchParams: { v?: string; m?: string } }) {
  const live = await getLiveSession();
  if (!live) redirect("/api/auth/logout?reason=inactive");
  const lead = hasLead(live.user.role) || live.user.adminGrant;
  if (searchParams.v === "members" && lead) {
    const month = /^(\d{4}-(0[1-9]|1[0-2])|W\d{4}-\d{2}-\d{2})$/.test(searchParams.m ?? "") ? searchParams.m! : await defaultReportMonth(null);
    return <ReportView key={month} lead initMonth={month} initTab="team" fixed />;
  }
  // 팀장 — 목록 맨 위에 「팀원 월간 보고」 한 줄(마감 안 지난 달)
  const mm = lead ? await defaultReportMonth(null) : null;
  const due = mm ? (await dueOf(mm)).date : null;
  return <TeamReports lead={lead} members={mm && due ? { month: mm, due } : null} />;
}
