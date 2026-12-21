// 팀 소개 — 슬로건 + 사람마다 직급 · 직책 · 파트 · 업무 범위 (2026-12-16)
import { redirect } from "next/navigation";
import { getLiveSession } from "@/lib/core/auth";
import TeamScreen from "@/components/home/Team";
import "@/styles/team.css";

export const dynamic = "force-dynamic";

export default async function V3About() {
  const live = await getLiveSession();
  if (!live) redirect("/api/auth/logout?reason=inactive");
  return <TeamScreen />;
}
