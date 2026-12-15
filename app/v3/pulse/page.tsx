// 요약 (2026-12-15) — 고객 메뉴 첫 화면. 오늘의 팀 미션 · 월 목표 · 결론 3줄 · 오늘 연락할 회원
import { redirect } from "next/navigation";
import { getLiveSession } from "@/lib/auth";
import Pulse from "@/components/ed/screens/Pulse";
import "../../ed-platform.css";
import "../../ed-insights.css";
import "../../ed-charts.css";
import "../../ed-pulse.css";
import "../../ed-open.css";
import "../../ed-linear.css";

export const dynamic = "force-dynamic";

export default async function V3Pulse() {
  const live = await getLiveSession();
  if (!live) redirect("/api/auth/logout?reason=inactive");
  return <Pulse />;
}
