// 고객상담 — GET: 전체(살아 있는 것) / POST: 등록 { receivedOn?, kind, customer, contact, channel, body, request, status?, ownerId?, nextOn? }
import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { createConsult, listConsults, mustSee } from "@/lib/consult";
import { isLeadUser } from "@/lib/task-permission";
import { fail } from "./_err";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const s = requireSession(); mustSee(s);
    return NextResponse.json({ consults: await listConsults(), me: { id: s.id, lead: isLeadUser(s) } });
  } catch (e) { return fail(e); }
}
export async function POST(request: Request) {
  try {
    const s = requireSession();
    const id = await createConsult(s, await request.json().catch(() => ({})));
    return NextResponse.json({ id });
  } catch (e) { return fail(e); }
}
