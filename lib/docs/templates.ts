// 문서 템플릿 — 새 페이지는 빈 페이지가 기본이고, 자주 쓰는 모양은 골라서 시작한다.
// 본문은 편집기(Tiptap) JSON 그대로. 페이지 안 표(dbEmbed)는 { tpl: 키 } 로 적어 두면
// 만들 때 서버가 그 표 페이지를 아래에 만들고 번호로 바꿔 넣는다(lib/docs/index.ts applyTemplate).
import type { DocCol } from "./words";

type J = Record<string, unknown>;
const t = (text: string, marks?: J[]): J => ({ type: "text", text, ...(marks ? { marks } : {}) });
const p = (text = ""): J => (text ? { type: "paragraph", content: [t(text)] } : { type: "paragraph" });
const h = (level: 1 | 2 | 3, text: string): J => ({ type: "heading", attrs: { level }, content: [t(text)] });
const ul = (...items: string[]): J => ({ type: "bulletList", content: items.map((x) => ({ type: "listItem", content: [p(x)] })) });
const ol = (...items: string[]): J => ({ type: "orderedList", content: items.map((x) => ({ type: "listItem", content: [p(x)] })) });
const todo = (...items: string[]): J => ({ type: "taskList", content: items.map((x) => ({ type: "taskItem", attrs: { checked: false }, content: [p(x)] })) });
const callout = (text: string): J => ({ type: "callout", content: [p(text)] });
const cell = (text: string, head = false): J => ({ type: head ? "tableHeader" : "tableCell", content: [p(text)] });
/** 「항목 | 내용」 두 칸 표 */
const kv = (rows: string[]): J => ({
  type: "table",
  content: [
    { type: "tableRow", content: [cell("항목", true), cell("내용", true)] },
    ...rows.map((r) => ({ type: "tableRow", content: [cell(r), cell("")] })),
  ],
});
const db = (tpl: string): J => ({ type: "dbEmbed", attrs: { tpl } });

export interface TemplateDb { title: string; schema: DocCol[] }
export interface DocTemplate { key: string; label: string; icon: string; desc: string; title: string; content: J; dbs?: Record<string, TemplateDb> }

export const TEMPLATES: DocTemplate[] = [
  {
    key: "survey", label: "설문조사 현황", icon: "📊", desc: "개요 · 응답 시트 · 주요 의견 · 다음 할 일", title: "설문조사 현황",
    content: { type: "doc", content: [
      callout("설문 이름 · 기간 · 대상 · 응답 수를 먼저 채우면 공유할 때 한눈에 보입니다."),
      h(2, "개요"), kv(["설문 이름", "기간", "대상", "응답 수", "담당"]),
      h(2, "응답 현황"), db("responses"),
      h(2, "주요 의견"), ul(""),
      h(2, "시사점 · 다음 할 일"), todo(""),
    ] },
    dbs: { responses: { title: "설문 응답", schema: [
      { id: "c_title", name: "응답자 · 기관", type: "title", width: 200 },
      { id: "c_kind", name: "구분", type: "select", options: ["학원", "학교", "기관", "개인"], width: 100 },
      { id: "c_score", name: "만족도", type: "number", width: 90 },
      { id: "c_date", name: "응답일", type: "date", width: 130 },
      { id: "c_note", name: "주요 의견", type: "text", width: 300 },
      { id: "c_follow", name: "후속 연락", type: "check", width: 90 },
    ] } },
  },
  {
    key: "event", label: "이벤트 기획", icon: "🎉", desc: "개요 · 목표 · 준비 일정 · 참여 현황 · 회고", title: "이벤트 기획",
    content: { type: "doc", content: [
      h(2, "개요"), kv(["이벤트 이름", "기간", "장소 · 채널", "대상", "예산", "담당"]),
      h(2, "목표"), ul(""),
      h(2, "준비 일정"), todo("기획 확정", "홍보물 제작", "신청 받기", "진행", "결과 정리"),
      h(2, "참여 현황"), db("people"),
      h(2, "결과 · 회고"), ul("잘된 점", "아쉬운 점", "다음에 바꿀 것"),
    ] },
    dbs: { people: { title: "신청 · 참여", schema: [
      { id: "c_title", name: "이름", type: "title", width: 160 },
      { id: "c_org", name: "소속", type: "text", width: 160 },
      { id: "c_contact", name: "연락처", type: "text", width: 140 },
      { id: "c_date", name: "신청일", type: "date", width: 130 },
      { id: "c_state", name: "상태", type: "select", options: ["신청", "확정", "참석", "불참"], width: 100 },
      { id: "c_note", name: "메모", type: "text", width: 240 },
    ] } },
  },
  {
    key: "meeting", label: "회의록", icon: "📝", desc: "일시 · 참석자 · 안건 · 결정 · 할 일", title: "회의록",
    content: { type: "doc", content: [
      kv(["일시", "장소", "참석자"]),
      h(2, "안건"), ol(""),
      h(2, "결정"), ul(""),
      h(2, "할 일"), todo(""),
    ] },
  },
  {
    key: "weekly", label: "주간 업무 기록", icon: "🗓️", desc: "이번 주 한 일 · 다음 주 할 일 · 이슈", title: "주간 업무 기록",
    content: { type: "doc", content: [
      h(2, "이번 주 한 일"), ul(""),
      h(2, "다음 주 할 일"), todo(""),
      h(2, "이슈 · 도움 필요"), ul(""),
    ] },
  },
];
export const templateOf = (key: unknown) => TEMPLATES.find((x) => x.key === key) ?? null;

// ── 회의 → 문서 (2026-12 점검) ─────────────────────────────────────
// 회의를 끝내면 「문서 › 회의록」 아래에 이 모양으로 한 장 만든다(lib/docs/index.ts createMeetingDoc).
export interface MeetingDocInput {
  meetingId: number; title: string; startedAt: string; endedAt: string; attendees: string[];
  agenda: { body: string; done: boolean }[]; decisions: string[]; proposals: string[];
  actions: { body: string; who: string; due: string | null; taskId: number | null; done: boolean }[];
  links: { body: string; url: string | null }[]; notes: string;
}
const link = (text: string, href: string): J => t(text, [{ type: "link", attrs: { href } }]);
const kst = (iso: string) => {
  const ms = Date.parse(iso.replace(" ", "T").replace(/\+00$/, "Z").replace(/([+-]\d\d)$/, "$1:00"));
  if (!Number.isFinite(ms)) return { d: "", hm: "" };
  const k = new Date(ms + 9 * 3600e3).toISOString();
  return { d: k.slice(0, 10), hm: k.slice(11, 16) };
};
export function meetingDocContent(m: MeetingDocInput): J {
  const s = kst(m.startedAt), e = kst(m.endedAt);
  const row = (k: string, v: J[]): J => ({ type: "tableRow", content: [cell(k, true), { type: "tableCell", content: [{ type: "paragraph", content: v }] }] });
  const list = (xs: string[], none: string) => (xs.length ? ul(...xs) : p(none));
  const notes = m.notes.trim()
    ? m.notes.trim().split(/\n/).map((line) => p(line.trimEnd()))
    : [p("(함께 쓴 회의록이 없습니다)")];
  const acts: J = m.actions.length ? {
    type: "taskList",
    content: m.actions.map((a) => ({ type: "taskItem", attrs: { checked: a.done }, content: [{ type: "paragraph", content: [
      t(a.body),
      ...(a.who || a.due ? [t(` — ${[a.who && `@${a.who}`, a.due && `기한 ${a.due}`].filter(Boolean).join(" · ")}`)] : []),
      ...(a.taskId ? [t(" "), link(`업무 #${a.taskId}`, `/v3/my?task=${a.taskId}`)] : []),
    ] }] })),
  } : p("(할 일 없음)");
  return { type: "doc", content: [
    { type: "table", content: [
      row("일시", [t(`${s.d} ${s.hm} – ${e.d && e.d !== s.d ? `${e.d} ` : ""}${e.hm}`)]),
      row("참석자", [t(m.attendees.join(", ") || "—")]),
      row("회의", [link("회의 화면에서 보기", `/v3/room/${m.meetingId}`)]),
    ] },
    h(2, "결정"), list(m.decisions, "(확정한 결정 없음)"),
    ...(m.proposals.length ? [h(3, "확정 못 한 제안"), ul(...m.proposals)] : []),
    h(2, "할 일"), acts,
    ...(m.agenda.length ? [h(2, "안건"), { type: "orderedList", content: m.agenda.map((a) => ({ type: "listItem", content: [p(`${a.done ? "✓ " : ""}${a.body}`)] })) }] : []),
    h(2, "회의록"), ...notes,
    ...(m.links.length ? [h(2, "자료 · 링크"), { type: "bulletList", content: m.links.map((l) => ({ type: "listItem", content: [{ type: "paragraph", content: [l.url ? link(l.body || l.url, l.url) : t(l.body)] }] })) }] : []),
  ] };
}
