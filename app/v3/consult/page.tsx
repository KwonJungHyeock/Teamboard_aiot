// 고객상담 (2026-12-09, 0052) — 들어온 상담 누적 · 담당 · 다음 연락. 뷰어는 못 본다(연락처가 개인정보).
import { redirect } from "next/navigation";
import { getLiveSession } from "@/lib/auth";
import Consults from "@/components/ed/screens/Consults";
import "../../ed-consult.css";
import "../../ed-linear.css";

export const dynamic = "force-dynamic";

export default async function V3Consult() {
  const live = await getLiveSession();
  if (!live) redirect("/api/auth/logout?reason=inactive");
  if (live.user.role === "viewer") redirect("/v3/my");
  return <Consults />;
}
