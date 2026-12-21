// 전체 내려받기(zip) — **관리자만**, 화면에서 직접(Claude 를 거친 세션은 못 받는다).
// 무엇이 들어가고 빠지는지는 lib/core/backup.ts 머리에 있다(플랫폼 고객 데이터 · 상담 연락처는 빠진다).
import { requireLiveAdmin, AuthError } from "@/lib/core/auth";
import { jsonError } from "@/lib/core/api";
import { logActivity } from "@/lib/activity";
import { viaClaude } from "@/lib/ai/claude-guard";
import { buildZip, collectBackup } from "@/lib/core/backup";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET() {
  try {
    const s = await requireLiveAdmin();
    if (viaClaude(s)) throw new AuthError(403, "전체 내려받기는 Claude 로 할 수 없습니다. 화면에서 하세요.");
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(new Date());
    const files = await collectBackup(s.id, today);
    const zip = buildZip(files);
    try {
      await logActivity({ userId: s.id, level: "warn", message: `${s.name}이(가) 전체 내려받기(zip)` });
    } catch (err) {
      console.error("[backup] 기록 실패:", err instanceof Error ? err.message : String(err));
    }
    const name = `teamboard-${today}.zip`;
    return new Response(new Uint8Array(zip), {
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="${name}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return jsonError(error);
  }
}
