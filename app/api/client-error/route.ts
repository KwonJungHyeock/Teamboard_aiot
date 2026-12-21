// 화면 오류 받기 (2026-12-21) — 오류 화면(app/error.tsx · app/v3/error.tsx · app/global-error.tsx)이 보낸다.
//   **로그인한 사람만**(서명된 세션) — 바깥에서 아무나 표를 채우지 못하게. 로그인 화면의 오류는 잃어도 된다.
import { NextResponse } from "next/server";
import { getSession } from "@/lib/core/auth";
import { recordError } from "@/lib/core/app-error";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const s = getSession();
  if (!s) return new NextResponse(null, { status: 401 });
  const b = await request.json().catch(() => ({})) as { path?: unknown; message?: unknown; digest?: unknown };
  await recordError({ source: "screen", actorId: s.id, path: b.path, message: b.message, digest: b.digest });
  return new NextResponse(null, { status: 204 });
}
