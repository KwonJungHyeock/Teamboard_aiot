// 임시 비밀번호 다시 발급 — **관리자만** (2026-12 점검 「비밀번호 초기화」).
//
// 구성원을 추가할 때와 같은 흐름이다: 임시 비밀번호를 새로 만들고, 다음 로그인에서 바꾸게
// 한다(must_change_pw). 비밀번호는 **응답에 한 번만** 실리고 어디에도 남기지 않는다 —
// 활동 기록에는 「누가 누구의 비밀번호를 다시 발급했는지」만 적는다.
// 그 사람이 이미 로그인해 있으면 다음 화면부터 「내 정보 › 비밀번호」로 보내진다(app/v3/layout.tsx).
import { NextResponse } from "next/server";
import { requireLiveAdmin, hashPassword, generateTempPassword, pwChangedNow, AuthError } from "@/lib/core/auth";
import { query, queryOne } from "@/lib/core/db";
import { logActivity } from "@/lib/activity";
import { jsonError } from "@/lib/core/api";
import { viaClaude } from "@/lib/ai/claude-guard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(_request: Request, { params }: { params: { id: string } }) {
  try {
    const session = await requireLiveAdmin();
    if (viaClaude(session)) throw new AuthError(403, "비밀번호는 Claude 로 다시 발급할 수 없습니다. 화면에서 하세요.");
    const id = Number(params.id);
    if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "잘못된 구성원입니다." }, { status: 400 });
    const member = await queryOne<{ display_name: string; is_active: boolean }>(
      `SELECT a.display_name, a.is_active FROM actor a JOIN account ac ON ac.actor_id = a.id WHERE a.id = $1 AND a.type = 'human'`, [id]);
    if (!member) return NextResponse.json({ error: "구성원을 찾을 수 없습니다." }, { status: 404 });
    if (!member.is_active) return NextResponse.json({ error: "지운 구성원입니다. 먼저 되살리세요." }, { status: 400 });

    const tempPassword = generateTempPassword();
    // 바꾼 때를 적는다 — 그 사람의 로그인된 기기는 모두 끊기고 임시 비밀번호로 다시 들어와야 한다
    await query(`UPDATE account SET password_hash = $1, must_change_pw = true, pw_changed_at = to_timestamp($3) WHERE actor_id = $2`, [hashPassword(tempPassword), id, pwChangedNow()]);
    try {
      await logActivity({ userId: session.id, level: "warn",
        message: `${session.name}이(가) 임시 비밀번호 다시 발급 — ${member.display_name}` });
    } catch (err) {
      console.error("[members] 비밀번호는 바꿨으나 기록에 실패:", err instanceof Error ? err.message : String(err));
    }
    return NextResponse.json({ tempPassword }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return jsonError(error);
  }
}
