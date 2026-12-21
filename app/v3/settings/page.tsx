// 설정 — 팀장 · 관리자. 계정 메뉴의 「설정」과 **같은 함수**(isLeadUser)로 가린다 —
// 메뉴에는 보이는데 누르면 튕기는 일이 없게(2026-12 점검).
import { redirect } from "next/navigation";
import { getLiveSession } from "@/lib/core/auth";
import { isAdmin } from "@/lib/core/types";
import { isLeadUser } from "@/lib/work/task-permission";
import { viaClaude } from "@/lib/ai/claude-guard";
import { deniedHref } from "@/lib/nav/denied";
import Settings from "@/components/account/Settings";
import "@/styles/platform.css";

export const dynamic = "force-dynamic";

export default async function V3Settings() {
  const live = await getLiveSession();
  if (!live) redirect("/api/auth/logout?reason=inactive");
  if (!isLeadUser(live.user)) redirect(deniedHref("settings"));
  return <Settings admin={isAdmin(live.user) && !viaClaude(live.user)} />;
}
