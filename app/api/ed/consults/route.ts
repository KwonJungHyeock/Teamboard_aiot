// 고객상담 — GET: 전체(살아 있는 것) · ?calendar=1&from&to 홈 달력용 다음 연락일(이름 · 담당만) / POST: 등록 { receivedOn?, kind, customer, contact, channel, body, request, status?, ownerId?, nextOn? }
import { NextResponse } from "next/server";
import { requireSession } from "@/lib/core/auth";
import { consultsForCalendar, createConsult, listConsults, mustSee } from "@/lib/insight/consult";
import { isLeadUser } from "@/lib/work/task-permission";
import { logAccess } from "@/lib/core/access-log";
import { fail } from "./_err";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const isDate = (v: string | null): v is string => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v);

export async function GET(request: Request) {
  try {
    const s = await requireSession(); mustSee(s);
    const u = new URL(request.url).searchParams;
    if (u.get("calendar") === "1") {
      const from = u.get("from"), to = u.get("to");
      if (!isDate(from) || !isDate(to)) return NextResponse.json({ error: "from/to(YYYY-MM-DD)가 필요합니다." }, { status: 400 });
      return NextResponse.json({ contacts: await consultsForCalendar(s, from, to) });
    }
    const consults = await listConsults();
    await logAccess(s.id, "consult_list", { n: consults.length });
    return NextResponse.json({ consults, me: { id: s.id, lead: isLeadUser(s) } });
  } catch (e) { return fail(e); }
}
export async function POST(request: Request) {
  try {
    const s = await requireSession();
    const id = await createConsult(s, await request.json().catch(() => ({})));
    return NextResponse.json({ id });
  } catch (e) { return fail(e); }
}
