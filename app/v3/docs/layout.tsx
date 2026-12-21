// 문서 (2026-12-15, 0053) — 왼쪽 페이지 나무는 페이지를 옮겨 다녀도 남는다.
import { redirect } from "next/navigation";
import { getLiveSession } from "@/lib/core/auth";
import DocsShell from "@/components/docs/DocsShell";
import "@/styles/docs.css";

export const dynamic = "force-dynamic";

export default async function DocsLayout({ children }: { children: React.ReactNode }) {
  const live = await getLiveSession();
  if (!live) redirect("/api/auth/logout?reason=inactive");
  return <DocsShell>{children}</DocsShell>;
}
