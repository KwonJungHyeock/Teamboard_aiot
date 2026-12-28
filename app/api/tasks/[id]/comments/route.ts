// 업무 코멘트 (파트 1 상세 패널) — task_comment 신규 테이블. signal comment(signal_id 전용)와 분리.
// 2026-12 점검 — 업무 상세 드로어의 「댓글」이 쓴다. 담당 · 함께하는 사람 · 만든 사람에게 알리고, 본문의 @이름도 알린다.
import { NextResponse } from "next/server";
import { requireSession } from "@/lib/core/auth";
import { visibleTaskSql } from "@/lib/core/visibility";
import { query, queryOne } from "@/lib/core/db";
import { logActivity } from "@/lib/activity";
import { jsonError } from "@/lib/core/api";
import { notify, notifyMentions } from "@/lib/activity/notify";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: { id: string } }) {
  try {
    const session = await requireSession();
    const id = Number(params.id);
    // 코멘트 본문은 제목보다 민감하다. 안 보이는 업무의 코멘트는 404 (§A3 ⑨).
    // 목록을 빈 배열로 돌려주면 "그 id 는 있는데 댓글이 없다"를 알려주는 셈이다.
    const visible = await queryOne<{ id: number }>(
      `SELECT id FROM task t WHERE id = $1 AND is_active = true AND ${visibleTaskSql("$2")}`,
      [id, session.id]
    );
    if (!visible) return NextResponse.json({ error: "업무를 찾을 수 없습니다." }, { status: 404 });
    const comments = await query<{ id: number; body: string; created_at: string; author_name: string; author_id: number }>(
      `SELECT c.id, c.body, c.created_at::text, a.display_name AS author_name, c.author_id
       FROM task_comment c JOIN actor a ON a.id = c.author_id
       WHERE c.task_id = $1 ORDER BY c.created_at ASC`,
      [id]
    );
    return NextResponse.json({ comments });
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request, { params }: { params: { id: string } }) {
  try {
    const session = await requireSession();
    const id = Number(params.id);
    const payload = await request.json();
    const text = String(payload.body ?? "").trim().slice(0, 2000);
    if (!text) return NextResponse.json({ error: "코멘트를 입력하세요." }, { status: 400 });

    const task = await queryOne<{ id: number; title: string; visibility: string; assignee_id: number | null; created_by: number | null }>(
      // 안 보이는 업무에는 댓글도 달 수 없다 (§A3 ⑨).
      `SELECT id, title, visibility, assignee_id, created_by FROM task t WHERE id = $1 AND is_active = true AND ${visibleTaskSql("$2")}`,
      [id, session.id]
    );
    if (!task) return NextResponse.json({ error: "업무를 찾을 수 없습니다." }, { status: 404 });

    const row = await queryOne<{ id: number; created_at: string }>(
      "INSERT INTO task_comment (task_id, author_id, body) VALUES ($1, $2, $3) RETURNING id, created_at::text",
      [id, session.id, text]
    );
    // 코멘트도 활동 타임라인(activity_log)에 남겨 상태 변경과 함께 이력으로 보이게 한다
    await logActivity({ userId: session.id, message: `${session.name} 코멘트: ${text.slice(0, 80)}`, taskId: id });
    // 이 업무에 걸린 사람들에게 — 개인(나만) 업무는 만든 사람만 보므로 알릴 사람이 없다
    if (task.visibility === "team") {
      const mentioned = await notifyMentions(text, session.id, "task", id, `댓글 · ${task.title}`);
      const members = await query<{ actor_id: number }>(`SELECT actor_id FROM task_member WHERE task_id = $1 AND is_active`, [id]);
      const to = new Set([task.assignee_id, task.created_by, ...members.map((m) => m.actor_id)].filter((x): x is number => !!x && x !== session.id));
      for (const u of Array.from(to)) {
        if (mentioned.includes(u)) continue;
        await notify({ userId: u, type: "reply", refType: "task", refId: id, snippet: `댓글 · ${task.title}`, actorId: session.id, bundle: true });
      }
    }
    return NextResponse.json({ id: row!.id, created_at: row!.created_at, author_name: session.name, author_id: session.id });
  } catch (error) {
    return jsonError(error);
  }
}
