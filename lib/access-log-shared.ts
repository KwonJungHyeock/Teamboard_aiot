// 접속기록 이름표 · 모양 — 화면에서도 쓴다(서버 전용 코드 없음)
export type AccessWhat = "view" | "email" | "consult_list" | "consult_open" | "consult_export" | "log_export";
export const ACCESS_LABEL: Record<AccessWhat, string> = {
  view: "플랫폼 회원 목록",
  email: "전체 이메일 열기",
  consult_list: "상담 목록",
  consult_open: "상담 상세",
  consult_export: "상담 엑셀",
  log_export: "접속기록 내려받기",
};

export interface AccessRow { id: number; at: string; who: string; what: AccessWhat; ref: number | null; n: number | null; full: boolean; ip: string | null }
