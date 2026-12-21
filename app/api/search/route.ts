// 앱 전체 검색 — 머리의 「검색」 단추와 ⌘K(Ctrl+K)가 쓰는 단일 엔드포인트 (2026-12 점검).
//
// 업무 · 사람 · 문서 · 회의 · 고객상담을 한 번에 훑는다. 각 줄은 **그 화면에서 볼 수 있는 것만**:
//   · 업무   — 남의 개인 업무는 제목조차 안 잡힌다(visibleTaskSql)
//   · 문서   — 팀 공개 + 내가 만든 나만 보기 페이지(lib/docs 와 같은 조건)
//   · 회의   — 팀 것이라 모두
//   · 상담   — 팀원부터(뷰어 X), **Claude 를 거친 세션은 안 잡는다.** 연락처 칸은 찾지도 보이지도 않는다
// 질의가 비면 최근 항목(업무 · 문서 · 회의)을 몇 개 돌려준다 — 창을 열자마자 쓸 수 있게.
import { NextResponse } from "next/server";
import { getLiveSession } from "@/lib/core/auth";
import { query } from "@/lib/core/db";
import { jsonError } from "@/lib/core/api";
import { visibleTaskSql } from "@/lib/core/visibility";
import { hasLead } from "@/lib/core/types";
import { isLeadUser } from "@/lib/work/task-permission";
import { viaClaude } from "@/lib/ai/claude-guard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export type SearchKind = "task" | "person" | "doc" | "meeting" | "consult";
export interface SearchHit {
  kind: SearchKind;
  id: number;
  title: string;
  meta: string;
  /** 누르면 갈 곳 */
  href: string;
}

const STATUS: Record<string, string> = {
  proposed: "제안", todo: "시작 전", doing: "진행", review: "검토", done: "완료", dropped: "중단",
  new: "새 상담", hold: "보류", live: "진행 중", ended: "끝남",
};
const day = (iso: string | null) => (iso ? iso.slice(0, 10).replace(/-/g, ".") : "");

export async function GET(request: Request) {
  try {
    const live = await getLiveSession();
    if (!live) return NextResponse.json({ error: "로그인이 만료되었습니다." }, { status: 401 });
    const s = live.user;
    const q = (new URL(request.url).searchParams.get("q") ?? "").trim().slice(0, 100);
    const like = `%${q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
    const lim = q ? 6 : 4;
    const lead = isLeadUser(s);
    // 상담은 팀원부터, 화면에서 직접 쓸 때만(lib/insight/consult.ts mustSee · 플랫폼 고객 정보와 같은 울타리)
    const consultOk = !!q && s.role !== "viewer" && !viaClaude(s);

    const [tasks, people, docs, meetings, consults] = await Promise.all([
      query<{ id: number; title: string; status: string; assignee: string | null; due_date: string | null }>(
        q
          ? `SELECT t.id, t.title, t.status, ac.display_name AS assignee, t.due_date::text
               FROM task t LEFT JOIN actor ac ON ac.id = t.assignee_id
              WHERE t.is_active = true AND t.title ILIKE $1 AND ${visibleTaskSql("$2")}
              ORDER BY t.status IN ('done','dropped'), t.id DESC LIMIT ${lim}`
          : `SELECT t.id, t.title, t.status, ac.display_name AS assignee, t.due_date::text
               FROM task t LEFT JOIN actor ac ON ac.id = t.assignee_id
              WHERE t.is_active = true AND t.status NOT IN ('done','dropped') AND ${visibleTaskSql("$1")}
              ORDER BY t.updated_at DESC LIMIT ${lim}`,
        q ? [like, s.id] : [s.id]
      ),
      q
        ? query<{ id: number; display_name: string; role: string | null }>(
            `SELECT a.id, a.display_name, ac.role FROM actor a JOIN account ac ON ac.actor_id = a.id
              WHERE a.is_active = true AND a.type = 'human' AND a.display_name ILIKE $1 ORDER BY a.id LIMIT ${lim}`,
            [like])
        : Promise.resolve([]),
      query<{ id: number; title: string; icon: string; updated_at: string }>(
        q
          ? `SELECT p.id, p.title, p.icon, p.updated_at::text FROM doc_page p
              WHERE p.is_active AND (p.visibility = 'team' OR p.created_by = $2)
                AND (p.title ILIKE $1 OR p.body_text ILIKE $1)
              ORDER BY (p.title ILIKE $1) DESC, p.updated_at DESC LIMIT ${lim}`
          : `SELECT p.id, p.title, p.icon, p.updated_at::text FROM doc_page p
              WHERE p.is_active AND (p.visibility = 'team' OR p.created_by = $1)
              ORDER BY p.updated_at DESC LIMIT ${lim}`,
        q ? [like, s.id] : [s.id]
      ),
      query<{ id: number; title: string; status: string; started_at: string }>(
        q
          ? `SELECT m.id, m.title, m.status, m.started_at::text FROM meeting m
              WHERE m.is_active AND (m.title ILIKE $1 OR m.notes ILIKE $1
                -- 끝난 회의의 회의록은 문서에서 고친다(3차) — 그 문서 내용으로도 찾는다(팀 공개일 때만)
                OR EXISTS (SELECT 1 FROM doc_page p WHERE p.id = m.doc_page_id AND p.is_active AND p.visibility = 'team' AND p.body_text ILIKE $1))
              ORDER BY m.started_at DESC LIMIT ${lim}`
          : `SELECT m.id, m.title, m.status, m.started_at::text FROM meeting m
              WHERE m.is_active ORDER BY (m.status = 'live') DESC, m.started_at DESC LIMIT 3`,
        q ? [like] : []
      ),
      consultOk
        ? query<{ id: number; customer: string; kind: string; status: string; received_on: string; request: string }>(
            // 연락처(contact)는 **찾지 않는다** — 번호 몇 자리로 사람을 거꾸로 찾는 길이 된다
            `SELECT c.id, c.customer, c.kind, c.status, c.received_on::text, c.request FROM consult c
              WHERE c.is_active AND (c.customer ILIKE $1 OR c.body ILIKE $1 OR c.request ILIKE $1)
              ORDER BY c.received_on DESC, c.id DESC LIMIT ${lim}`,
            [like])
        : Promise.resolve([]),
    ]);

    const hits: SearchHit[] = [
      ...tasks.map((t) => ({
        kind: "task" as const, id: t.id, title: t.title,
        meta: [t.assignee, STATUS[t.status] ?? t.status, t.due_date ? `마감 ${day(t.due_date)}` : ""].filter(Boolean).join(" · "),
        href: `?task=${t.id}`,
      })),
      ...people.map((a) => ({
        kind: "person" as const, id: a.id, title: a.display_name,
        meta: hasLead(a.role) ? "팀장" : "팀원",
        // 성과 카드는 팀장이 누구든 · 팀원은 자기 것만 — 그 밖에는 그 사람 업무 목록으로
        href: lead || a.id === s.id ? `/v3/people/${a.id}` : `/v3/tasks?who=${a.id}`,
      })),
      ...docs.map((d) => ({
        kind: "doc" as const, id: d.id, title: d.title || "제목 없음",   // 이모지 아이콘은 화면에 그리지 않는다(DB 에는 남는다)
        meta: `고친 날 ${day(d.updated_at)}`, href: `/v3/docs/${d.id}`,
      })),
      ...meetings.map((m) => ({
        kind: "meeting" as const, id: m.id, title: m.title,
        meta: [STATUS[m.status] ?? m.status, day(m.started_at)].filter(Boolean).join(" · "), href: `/v3/room/${m.id}`,
      })),
      ...consults.map((c) => ({
        kind: "consult" as const, id: c.id, title: c.customer || (c.request || "").slice(0, 40) || `상담 #${c.id}`,
        meta: [c.kind, STATUS[c.status] ?? c.status, day(c.received_on)].filter(Boolean).join(" · "), href: `/v3/consult?c=${c.id}`,
      })),
    ];

    return NextResponse.json({ hits, recent: !q });
  } catch (error) {
    return jsonError(error);
  }
}
