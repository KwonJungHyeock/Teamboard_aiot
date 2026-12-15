// 회원 단가 · 가격 분석 (2026-12-15) — 회원 1명당 비용 · 트래픽 · 콘텐츠 소비, 가입 유형별, 가격 적정성, 시나리오
import { redirect } from "next/navigation";
import { getLiveSession } from "@/lib/auth";
import UnitPrice from "@/components/ed/screens/UnitPrice";
import "../../ed-platform.css";
import "../../ed-insights.css";
import "../../ed-charts.css";
import "../../ed-pulse.css";
import "../../ed-linear.css";

export const dynamic = "force-dynamic";

export default async function V3Unit() {
  const live = await getLiveSession();
  if (!live) redirect("/api/auth/logout?reason=inactive");
  return <UnitPrice />;
}
