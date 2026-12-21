// 월간 · 주간 보고(개인 · 0042 · 0058). 내 보고 읽기 · 쓰기 · 내기 · 되돌리기 · 팀장 마감일 · 알림 보내기.
//   GET  ?m=YYYY-MM | WYYYY-MM-DD  { month, mine, due? }   due 는 월간만(마감일 「다음 달 N일」)
//   PUT  { month, body }           내 보고 저장(쓰는 중)
//   POST { month, action }         action: submit | withdraw | remind(팀장) | deadline(팀장, { day })
// AI 초안은 `/api/ed/report/draft`(흘려 쓴다).
import { NextResponse } from "next/server";
import { getLiveSession } from "@/lib/core/auth";
import { jsonError } from "@/lib/core/api";
import { hasLead } from "@/lib/core/types";
import { viaClaude } from "@/lib/ai/claude-guard";
import { checkPeriod, dueOf, getMine, isWeek, MonthlyError, remindNow, saveBody, setDueDay, submit, withdraw } from "@/lib/report/monthly";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const lead = (u: { role: string; adminGrant: boolean }) => hasLead(u.role) || u.adminGrant;
const fail = (e: unknown) => (e instanceof MonthlyError ? NextResponse.json({ error: e.message }, { status: e.status }) : jsonError(e));

export async function GET(request: Request) {
  try {
    const live = await getLiveSession();
    if (!live) return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
    const month = checkPeriod(new URL(request.url).searchParams.get("m"));
    return NextResponse.json({ month, mine: await getMine(live.user.id, month), due: isWeek(month) ? null : await dueOf(month) });
  } catch (e) { return fail(e); }
}

export async function PUT(request: Request) {
  try {
    const live = await getLiveSession();
    if (!live) return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
    const p = await request.json().catch(() => ({}));
    const month = checkPeriod(p.month);
    const cur = await getMine(live.user.id, month);
    if (cur?.status === "submitted") throw new MonthlyError("낸 보고는 고칠 수 없습니다. 되돌린 뒤에 고치세요.", 409);
    return NextResponse.json({ mine: await saveBody(live.user.id, month, p.body) });
  } catch (e) { return fail(e); }
}

export async function POST(request: Request) {
  try {
    const live = await getLiveSession();
    if (!live) return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
    const p = await request.json().catch(() => ({}));
    const month = checkPeriod(p.month);
    const u = live.user;
    if (p.action === "submit") return NextResponse.json({ mine: await submit(u.id, u.name, month) });
    if (p.action === "withdraw") return NextResponse.json({ mine: await withdraw(u.id, u.name, month) });
    if (p.action === "remind" || p.action === "deadline") {
      if (!lead(u)) throw new MonthlyError("팀장만 합니다.", 403);
      if (viaClaude(u)) throw new MonthlyError("알림 · 마감일은 앱 화면에서 직접 해 주세요.", 403);
      if (p.action === "remind") return NextResponse.json(await remindNow(month, { id: u.id, name: u.name }));
      if (isWeek(month)) throw new MonthlyError("마감일은 월간 보고에만 있습니다.");
      await setDueDay(p.day, u.id);
      return NextResponse.json({ due: await dueOf(month) });
    }
    throw new MonthlyError("할 수 없는 일입니다.");
  } catch (e) { return fail(e); }
}
