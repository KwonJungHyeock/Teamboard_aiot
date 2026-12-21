// 플랫폼 데이터 받기 — POST 묶음(JSON, gzip 이어도 된다)
//   수집기: Authorization: Bearer pfk_… (관리자가 「수집 키」로 만든 것)
//   관리자: 화면에서 묶음 파일 올리기(로그인 세션)
import { NextResponse } from "next/server";
import { gunzipSync } from "node:zlib";
import { AuthError, getLiveSession } from "@/lib/core/auth";
import { viaClaude } from "@/lib/ai/claude-guard";
import { isAdmin } from "@/lib/core/types";
import { MAX_BUNDLE_BYTES, PfError, ingest, keyOk, readBundle } from "@/lib/insight/platform";
import { fail } from "../_err";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(request: Request) {
  try {
    const auth = request.headers.get("authorization") ?? "";
    const bearer = auth.match(/^Bearer\s+(pfk_\S+)$/i)?.[1];
    let source: "collector" | "upload" = "collector";
    let by: number | null = null;
    if (bearer) {
      if (!(await keyOk(bearer))) throw new PfError("수집 키가 맞지 않습니다. 플랫폼 현황에서 키를 다시 만들어 수집기에 넣으세요.", 401);
    } else {
      const live = await getLiveSession();
      if (!live) throw new AuthError(401, "수집 키나 로그인이 필요합니다.");
      if (!isAdmin(live.user) || viaClaude(live.user)) throw new PfError("데이터 올리기는 관리자만 합니다.", 403);
      source = "upload"; by = live.user.id;
    }
    let buf = Buffer.from(await request.arrayBuffer());
    if (!buf.length) throw new PfError("보낸 내용이 비었습니다.");
    if (buf[0] === 0x1f && buf[1] === 0x8b) {
      try { buf = gunzipSync(buf, { maxOutputLength: MAX_BUNDLE_BYTES }); }
      catch { throw new PfError("압축을 풀지 못했습니다(너무 크거나 깨진 파일)."); }
    }
    if (buf.length > MAX_BUNDLE_BYTES) throw new PfError("묶음이 너무 큽니다.", 413);
    let raw: unknown;
    try { raw = JSON.parse(buf.toString("utf8").replace(/^﻿/, "")); }
    catch { throw new PfError("JSON 으로 읽을 수 없습니다. 수집 SQL 결과 그대로인지 확인하세요."); }
    const out = await ingest(readBundle(raw), source, by);
    return NextResponse.json({ ok: true, ...out });
  } catch (e) { return fail(e); }
}
