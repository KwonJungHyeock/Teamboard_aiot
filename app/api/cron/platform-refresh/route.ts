// 플랫폼 데이터 갱신 — 매일 KST 04:20 (UTC 19:20, vercel.json "20 19 * * *")
//   플랫폼 수집기(04:00)가 보낸 뒤, Vercel 방문 · 비용을 미리 받아 둔다(아침에 화면이 바로 뜨게).
//   외부 무인증 호출은 막는다 — goal-snapshot 과 같은 규칙(CRON_SECRET 또는 Vercel 내부 헤더)
import { NextResponse } from "next/server";
import { webView } from "@/lib/insight/vercel-web";
import { costView } from "@/lib/insight/cost-settings";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function isCronCaller(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (secret) return request.headers.get("authorization") === `Bearer ${secret}`;
  return request.headers.get("x-vercel-cron") === "1";
}

export async function GET(request: Request) {
  if (!isCronCaller(request)) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const [web, cost] = await Promise.allSettled([webView(true), costView(true)]);
  const out = (r: PromiseSettledResult<{ configured: boolean; error?: string }>) =>
    r.status === "fulfilled" ? (r.value.configured ? (r.value.error ? `오류: ${r.value.error}` : "ok") : "토큰 없음") : `실패: ${String(r.reason)}`;
  return NextResponse.json({ web: out(web), cost: out(cost) });
}
