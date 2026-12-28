// 고객 정보 접속기록 — GET: 관리자 점검(?csv=1 내려받기, 그것도 기록) / POST: 화면에서 하는 일 기록 { what: "consult_export", n }
import { NextResponse } from "next/server";
import { requireSession } from "@/lib/core/auth";
import { viaClaude } from "@/lib/ai/claude-guard";
import { isAdmin } from "@/lib/core/types";
import { PfError } from "@/lib/insight/platform";
import { accessCsv, accessReview, logAccess } from "@/lib/core/access-log";
import { fail } from "../_err";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const s = await requireSession();
    if (viaClaude(s) || !isAdmin(s)) throw new PfError("접속기록은 관리자만 볼 수 있습니다.", 403);
    if (new URL(request.url).searchParams.get("csv") === "1") {
      await logAccess(s.id, "log_export", { strict: true });
      return new NextResponse(await accessCsv(), { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="access-log.csv"` } });
    }
    return NextResponse.json(await accessReview());
  } catch (e) { return fail(e); }
}

export async function POST(request: Request) {
  try {
    const s = await requireSession();
    if (s.role === "viewer") throw new PfError("고객상담은 팀원부터 볼 수 있습니다.", 403);
    const b = await request.json().catch(() => ({})) as { what?: string; n?: unknown };
    if (b.what !== "consult_export") throw new PfError("기록할 수 없는 일입니다.");
    const n = Number(b.n);
    await logAccess(s.id, "consult_export", { n: Number.isInteger(n) && n >= 0 ? n : null, strict: true });
    return NextResponse.json({ ok: true });
  } catch (e) { return fail(e); }
}
