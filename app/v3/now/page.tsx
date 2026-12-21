// 현황 (2026-12-21) — 인사이트 첫 화면. 오늘 가입 · 방문 · 수업 중 · 이번 달 매출과 하루 띠
import { redirect } from "next/navigation";
import { getLiveSession } from "@/lib/core/auth";
import Now from "@/components/insight/Now";
import "@/styles/platform.css";
import "@/styles/pulse.css";
import "@/styles/now.css";

export const dynamic = "force-dynamic";

export default async function V3Now() {
  const live = await getLiveSession();
  if (!live) redirect("/api/auth/logout?reason=inactive");
  return <Now />;
}
