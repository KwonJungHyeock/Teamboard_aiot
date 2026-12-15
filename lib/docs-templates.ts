// 문서 템플릿 — 새 페이지는 빈 페이지가 기본이고, 자주 쓰는 모양은 골라서 시작한다.
// 본문은 편집기(Tiptap) JSON 그대로. 페이지 안 표(dbEmbed)는 { tpl: 키 } 로 적어 두면
// 만들 때 서버가 그 표 페이지를 아래에 만들고 번호로 바꿔 넣는다(lib/docs.ts applyTemplate).
import type { DocCol } from "./docs-words";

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
    key: "survey", label: "설문조사 현황", icon: "📊", desc: "개요 · 응답 표 · 주요 의견 · 다음 할 일", title: "설문조사 현황",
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
