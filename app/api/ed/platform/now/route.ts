// 현황 10분 묶음 — 새벽 묶음(../ingest)과 다른 주소 · 다른 표(pf_live). 모양: lib/insight/now.ts LiveBundle
//   POST: 플랫폼 쪽 수집기가 10분마다 보낸다. 열쇠는 새벽 묶음과 같은 「수집 키」(Authorization: Bearer pfk_…).
//   GET : 오늘 받은 것 중 가장 최근 것(6시간 안). 없으면 { live: null } — 화면은 새벽 묶음의 「어제 하루」로 보인다.
//         뷰어 · Claude 세션은 늘 null(가입 · 수업 목록을 보지 않는다).
import { NextResponse } from "next/server";
import { gunzipSync } from "node:zlib";
import { requireSession } from "@/lib/core/auth";
import { viaClaude } from "@/lib/ai/claude-guard";
import { PfError, keyOk } from "@/lib/insight/platform";
import { MAX_LIVE_BYTES, latestLive, readLive, saveLive } from "@/lib/insight/live";
import { fail } from "../_err";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const s = await requireSession();
    if (s.role === "viewer" || viaClaude(s)) return NextResponse.json({ live: null });
    return NextResponse.json({ live: await latestLive() });
  } catch (e) { return fail(e); }
}

export async function POST(request: Request) {
  try {
    const key = (request.headers.get("authorization") ?? "").match(/^Bearer\s+(pfk_\S+)$/i)?.[1];
    if (!key || !(await keyOk(key))) throw new PfError("수집 키가 맞지 않습니다. 새벽 묶음과 같은 키를 넣으세요.", 401);
    let buf = Buffer.from(await request.arrayBuffer());
    if (!buf.length) throw new PfError("보낸 내용이 비었습니다.");
    if (buf[0] === 0x1f && buf[1] === 0x8b) {
      try { buf = gunzipSync(buf, { maxOutputLength: MAX_LIVE_BYTES }); }
      catch { throw new PfError("압축을 풀지 못했습니다(너무 크거나 깨진 파일)."); }
    }
    if (buf.length > MAX_LIVE_BYTES) throw new PfError("묶음이 너무 큽니다(1MB 까지).", 413);
    let raw: unknown;
    try { raw = JSON.parse(buf.toString("utf8").replace(/^﻿/, "")); }
    catch { throw new PfError("JSON 으로 읽을 수 없습니다."); }
    return NextResponse.json({ ok: true, ...(await saveLive(readLive(raw))) });
  } catch (e) { return fail(e); }
}
