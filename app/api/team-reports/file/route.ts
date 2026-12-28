// 보고 파일 내려주기 — 로그인한 팀원만, 살아 있는 보고의 경로만. 없거나 규칙 밖이면 404.
//   GET ?p=reports/<보고 번호>/<uuid>-<이름>
import { NextResponse } from "next/server";
import { requireSession } from "@/lib/core/auth";
import { queryOne } from "@/lib/core/db";
import { blobEnabled, buildBlobResponse, getPrivate } from "@/lib/files/blob";
import { localMode, readLocal, reportIdOfPath } from "@/lib/report/files";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const notFound = () => new NextResponse(null, { status: 404 });

export async function GET(request: Request) {
  if (!(await requireSession().catch(() => null))) return new NextResponse(null, { status: 401 });
  const p = new URL(request.url).searchParams.get("p") ?? "";
  const reportId = reportIdOfPath(p);
  if (!reportId) return notFound();
  const r = await queryOne<{ id: number }>(`SELECT id FROM team_report WHERE id = $1 AND is_active`, [reportId]);
  if (!r) return notFound();
  // ?dl=파일명 — 내려받기로(확정 PDF)
  const dl = new URL(request.url).searchParams.get("dl");
  const disp = dl ? `attachment; filename*=UTF-8''${encodeURIComponent(dl.replace(/[\r\n"]/g, ""))}` : null;
  if (blobEnabled()) {
    try {
      const got = await getPrivate(p, request.headers.get("if-none-match"));
      if (!got) return notFound();
      const res = buildBlobResponse(got);
      if (disp) res.headers.set("Content-Disposition", disp);
      return res;
    } catch (e) {
      console.error(`[team-report file] ${p}`, e instanceof Error ? e.message : e);
      return notFound();
    }
  }
  if (!localMode()) return notFound();
  const f = await readLocal(p);
  if (!f) return notFound();
  return new NextResponse(new Uint8Array(f.body), { headers: { "Content-Type": f.type, "Cache-Control": "private, no-cache", "X-Content-Type-Options": "nosniff", ...(disp ? { "Content-Disposition": disp } : {}) } });
}
