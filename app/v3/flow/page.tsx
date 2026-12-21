// 흐름 (2026-12-21) — 인사이트 둘째 탭. 옛 핵심 지표(/v3/pulse) · 분석(/v3/an/*)을 합친 화면. 옛 주소는 lib/nav/routes.ts V3_MOVED 가 넘긴다
import { redirect } from "next/navigation";
import { getLiveSession } from "@/lib/core/auth";
import Flow from "@/components/insight/Flow";
import "@/styles/platform.css";
import "@/styles/insights.css";
import "@/styles/charts.css";
import "@/styles/linear.css";
import "@/styles/analysis.css";
import "@/styles/pulse.css";

export const dynamic = "force-dynamic";

export default async function V3Flow() {
  const live = await getLiveSession();
  if (!live) redirect("/api/auth/logout?reason=inactive");
  return <Flow />;
}
