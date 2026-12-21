// 인사이트 분석 — 유입 · 수업 · 콘텐츠 · 비용·매출 (2026-12-16). 핵심 지표: 이번 주 수업 연 선생님
import { notFound, redirect } from "next/navigation";
import { getLiveSession } from "@/lib/core/auth";
import AnalysisScreen from "@/components/insight/Analysis";
import type { StageKey } from "@/components/insight/an-kit";
import "@/styles/platform.css";
import "@/styles/insights.css";
import "@/styles/charts.css";
import "@/styles/linear.css";
import "@/styles/analysis.css";
import "@/styles/pulse.css"; // 가격 분석(UnitPrice)이 비용 · 매출 아래에 들어온다

export const dynamic = "force-dynamic";
const STAGES: StageKey[] = ["in", "run", "content", "money"];

export default async function V3Analysis({ params }: { params: { stage: string } }) {
  const live = await getLiveSession();
  if (!live) redirect("/api/auth/logout?reason=inactive");
  const { stage } = params;
  if (!STAGES.includes(stage as StageKey)) notFound();
  return <AnalysisScreen stage={stage as StageKey} />;
}
