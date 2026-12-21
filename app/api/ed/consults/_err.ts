// 고객상담 API 공통 — 규칙 오류는 사람 말로
import { NextResponse } from "next/server";
import { jsonError } from "@/lib/core/api";
import { ConsultError, ConsultTaskTaken } from "@/lib/insight/consult";

export function fail(e: unknown) {
  if (e instanceof ConsultTaskTaken) return NextResponse.json({ error: e.message, taskId: e.taskId }, { status: e.status });
  if (e instanceof ConsultError) return NextResponse.json({ error: e.message }, { status: e.status });
  return jsonError(e);
}
