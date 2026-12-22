// 카페24 구매 — GET: 연결 상태 + K-1 · K-2 · K-3 품목(개인정보 없음). PUT: K-1 · K-2 · K-3 상품번호(관리자)
//   뷰어 · Claude 세션은 상태만 보고 품목은 못 본다. 규칙 · 저장: lib/insight/cafe24.ts
import { NextResponse } from "next/server";
import { buyView, cafe24Status, setProducts } from "@/lib/insight/cafe24";
import { viaClaude } from "@/lib/ai/claude-guard";
import { fail } from "../platform/_err";
import { me } from "./_c24";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const s = await me();
    const status = await cafe24Status(s);
    if (s.role === "viewer" || viaClaude(s)) return NextResponse.json({ status, view: null });
    return NextResponse.json({ status, view: await buyView(s) });
  } catch (e) { return fail(e); }
}

export async function PUT(request: Request) {
  try {
    const s = await me();
    return NextResponse.json({ products: await setProducts(s, await request.json().catch(() => ({}))) });
  } catch (e) { return fail(e); }
}
