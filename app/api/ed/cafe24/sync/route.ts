// 카페24 새로 받기 — 팀원이 누른다(뷰어 · Claude 세션 막음). 한 번에 30초까지, 남으면 { more: true } — 화면이 이어 부른다
import { NextResponse } from "next/server";
import { syncCafe24 } from "@/lib/insight/cafe24";
import { fail } from "../../platform/_err";
import { me } from "../_c24";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST() {
  try { return NextResponse.json(await syncCafe24(await me())); }
  catch (e) { return fail(e); }
}
