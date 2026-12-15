// 운영 분석 (2026-12-15) — 플랫폼 데이터 · Vercel 비용 · 방문으로 원가 · 계정당 비용 · 예상 매출 · 활성지수 · 특이사항
import { redirect } from "next/navigation";
import { getLiveSession } from "@/lib/auth";
import Insights from "@/components/ed/screens/Insights";
import "../../ed-platform.css";
import "../../ed-insights.css";
import "../../ed-charts.css";
import "../../ed-pulse.css";
import "../../ed-linear.css";

export const dynamic = "force-dynamic";

export default async function V3Insights() {
  const live = await getLiveSession();
  if (!live) redirect("/api/auth/logout?reason=inactive");
  return <Insights />;
}
