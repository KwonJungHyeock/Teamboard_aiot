// 고객상담(0052) 낱말 — 구분 · 경로 · 상태, 그리고 한 줄 붙여넣기 풀기. 화면 · 서버 · Claude 도구가 같이 쓴다.
// 상태 값은 DB CHECK(db/migrations/0052_consult.sql)와 같아야 한다.

export const CONSULT_KINDS = ["학원", "학교", "기관", "기업", "개인", "기타"] as const;
export const CONSULT_CHANNELS = ["전화", "문자", "이메일", "홈페이지", "카카오톡", "방문", "기타"] as const;
export const CONSULT_STATUSES = [
  { key: "new", label: "접수" },
  { key: "doing", label: "진행" },
  { key: "done", label: "완료" },
  { key: "hold", label: "보류" },
] as const;
export type ConsultStatus = (typeof CONSULT_STATUSES)[number]["key"];
export const isConsultStatus = (v: unknown): v is ConsultStatus => CONSULT_STATUSES.some((s) => s.key === v);
export const consultStatusLabel = (k: string) => CONSULT_STATUSES.find((s) => s.key === k)?.label ?? k;

const PHONE = /(0\d{1,2})[\s.-]*(\d{3,4})[\s.-]*(\d{4})/;
const EMAIL = /[^\s/]+@[^\s/]+\.[^\s/]+/;
/** 전화번호 모양을 010-1234-5678 로 맞춘다. 전화번호가 아니면 그대로 */
export function tidyContact(v: string): string {
  const t = v.trim();
  const m = t.match(PHONE);
  return m && m[0].replace(/\D/g, "").length === t.replace(/\D/g, "").length ? `${m[1]}-${m[2]}-${m[3]}` : t;
}

export interface ParsedConsult { kind: string; customer: string; contact: string; body: string; request: string }
/**
 * 「학원 / 010 1234 5678 / 상담 내용 / 요청 사항」처럼 「/」로 나눈 한 줄을 칸으로 푼다.
 *   · 전화번호 · 이메일 모양 조각 → 연락처
 *   · 구분 낱말(학원 · 학교 …)로 시작하는 짧은 조각 → 구분(뒤에 붙은 말은 고객 이름)
 *   · 남은 조각은 순서대로 상담 내용 → 요청 사항(셋째부터는 요청 사항에 이어 붙인다)
 * 「/」가 없으면 통째로 상담 내용. 앞의 「1.」 같은 번호는 뗀다.
 */
export function parseConsultLine(raw: string): ParsedConsult {
  const out: ParsedConsult = { kind: "", customer: "", contact: "", body: "", request: "" };
  const text = raw.replace(/^\s*\d+[.)]\s*/, "").trim();
  if (!text.includes("/")) { out.body = text; return out; }
  const rest: string[] = [];
  for (const part of text.split("/").map((p) => p.trim()).filter(Boolean)) {
    if (!out.contact && (PHONE.test(part) || EMAIL.test(part)) && part.length <= 40) { out.contact = tidyContact(part); continue; }
    const k = CONSULT_KINDS.find((x) => part === x || part.startsWith(`${x} `));
    if (!out.kind && k && part.length <= 30) { out.kind = k; out.customer = part.slice(k.length).trim(); continue; }
    rest.push(part);
  }
  out.body = rest[0] ?? "";
  out.request = rest.slice(1).join(" / ");
  return out;
}
