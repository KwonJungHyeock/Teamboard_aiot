// 오류 기록 보기 — **관리자만**, 화면에서 직접(Claude 를 거친 세션은 못 본다). 쓰는 쪽은 lib/core/app-error.ts.
//   지난 7일 · 마지막으로 난 순서 · 30줄까지. 주소는 기록할 때 이미 물음표 뒤를 뺐다.
import { NextResponse } from "next/server";
import { requireLiveAdmin, AuthError } from "@/lib/core/auth";
import { jsonError } from "@/lib/core/api";
import { viaClaude } from "@/lib/ai/claude-guard";
import { listErrors } from "@/lib/core/app-error";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const s = await requireLiveAdmin();
    if (viaClaude(s)) throw new AuthError(403, "오류 기록은 Claude 로 볼 수 없습니다. 화면에서 보세요.");
    return NextResponse.json(await listErrors(7, 30));
  } catch (e) {
    return jsonError(e);
  }
}
