// 문서 API 공통 — 규칙 오류는 사람 말로(저장 충돌은 지금 version 을 함께)
import { NextResponse } from "next/server";
import { jsonError } from "@/lib/core/api";
import { DocError } from "@/lib/docs";

export function fail(e: unknown) {
  if (e instanceof DocError) return NextResponse.json({ error: e.message, ...(e.extra ?? {}) }, { status: e.status });
  return jsonError(e);
}
export const idOf = (v: string) => { const n = Number(v); return Number.isInteger(n) && n > 0 ? n : null; };
