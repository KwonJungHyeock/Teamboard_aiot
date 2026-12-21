// 전체 데이터 (2026-12-15 플랫폼 현황 → 2026-12-17) — 에듀이노 플랫폼(AWS) 원본 표. 모두 본다(이메일은 관리자만 전체)
import { redirect } from "next/navigation";
import { getLiveSession } from "@/lib/core/auth";
import Platform from "@/components/insight/Platform";
import "@/styles/platform.css";
import "@/styles/insights.css";
import "@/styles/charts.css";
import "@/styles/pulse.css";
import "@/styles/linear.css";

export const dynamic = "force-dynamic";

export default async function V3Platform() {
  const live = await getLiveSession();
  if (!live) redirect("/api/auth/logout?reason=inactive");
  return <Platform />;
}
