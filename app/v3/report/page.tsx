// 월간 보고(개인 · 0042) — 디자인 v1.0 (monthly-report.dc.html). 내 보고 쓰기 · 내기. 팀원 보고 확인은 「팀 보고」 안(?v=members).
// 알림함에서 오면 `?r=보고번호` — 그 보고의 달 · 탭으로 연다.
import { redirect } from "next/navigation";
import { getLiveSession } from "@/lib/core/auth";
import { queryOne } from "@/lib/core/db";
import { hasLead } from "@/lib/core/types";
import { defaultReportMonth } from "@/lib/report/monthly";
import ReportView from "@/components/report/ReportView";
import "@/styles/log.css";
import "@/styles/report.css";

export const dynamic = "force-dynamic";

export default async function V3Report({ searchParams }: { searchParams: { m?: string; tab?: string; r?: string } }) {
  const live = await getLiveSession();
  if (!live) redirect("/api/auth/logout?reason=inactive");
  const lead = hasLead(live.user.role) || live.user.adminGrant;
  let month = /^(\d{4}-(0[1-9]|1[0-2])|W\d{4}-\d{2}-\d{2})$/.test(searchParams.m ?? "") ? searchParams.m! : await defaultReportMonth(live.user.id);
  let tab: "mine" | "team" = searchParams.tab === "team" && lead ? "team" : "mine";
  const rid = Number(searchParams.r);
  if (Number.isInteger(rid) && rid > 0) {
    const r = await queryOne<{ month: string; actor_id: number }>(`SELECT month, actor_id FROM monthly_report WHERE id = $1`, [rid]);
    if (r) { month = r.month; tab = r.actor_id === live.user.id ? "mine" : lead ? "team" : "mine"; }
  }
  // 팀원 보고 확인은 팀 보고 안으로 옮겼다(2026-12-17) — 옛 주소 · 알림은 그쪽으로
  if (tab === "team") redirect(`/v3/reports?v=members&m=${month}`);
  return <ReportView key={month} lead={lead} initMonth={month} initTab="mine" />;
}
