// 플랫폼 현황 (2026-12-15, 0054) — 에듀이노 플랫폼(AWS) 고객 · 이용권 · 활성지수. 모두 본다(이메일은 관리자만 전체)
import { redirect } from "next/navigation";
import { getLiveSession } from "@/lib/auth";
import Platform from "@/components/ed/screens/Platform";
import "../../ed-platform.css";
import "../../ed-charts.css";
import "../../ed-pulse.css";
import "../../ed-linear.css";

export const dynamic = "force-dynamic";

export default async function V3Platform() {
  const live = await getLiveSession();
  if (!live) redirect("/api/auth/logout?reason=inactive");
  return <Platform />;
}
