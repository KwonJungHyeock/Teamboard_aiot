// 핵심 지표 (2026-12-15 요약 → 2026-12-17) — 인사이트 메뉴 첫 화면. 숫자 다섯과 그 근거(계산식 · 출처 · 검산 · 명단)
import { redirect } from "next/navigation";
import { getLiveSession } from "@/lib/auth";
import Pulse from "@/components/ed/screens/Pulse";
import "../../ed-platform.css";
import "../../ed-insights.css";
import "../../ed-charts.css";
import "../../ed-pulse.css";
import "../../ed-linear.css";

export const dynamic = "force-dynamic";

export default async function V3Pulse() {
  const live = await getLiveSession();
  if (!live) redirect("/api/auth/logout?reason=inactive");
  return <Pulse />;
}
