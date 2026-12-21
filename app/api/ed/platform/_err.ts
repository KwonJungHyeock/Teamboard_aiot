// 플랫폼 현황 API 공통 — 규칙 오류는 사람 말로
import { NextResponse } from "next/server";
import { jsonError } from "@/lib/core/api";
import { PfError } from "@/lib/insight/platform";

export function fail(e: unknown) {
  if (e instanceof PfError) return NextResponse.json({ error: e.message }, { status: e.status });
  return jsonError(e);
}
