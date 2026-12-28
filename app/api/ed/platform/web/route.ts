// 웹 방문 — GET: Vercel Web Analytics 합계(30분 캐시). ?refresh=1 은 관리자만(바로 다시 가져오기)
import { NextResponse } from "next/server";
import { requireSession } from "@/lib/core/auth";
import { isAdmin } from "@/lib/core/types";
import { webView } from "@/lib/insight/vercel-web";
import { fail } from "../_err";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: Request) {
  try {
    const s = await requireSession();
    const force = new URL(request.url).searchParams.get("refresh") === "1" && isAdmin(s);
    return NextResponse.json(await webView(force));
  } catch (e) { return fail(e); }
}
