// 지표 정의 — 한 곳 (2026-12-17 v1).
//   화면의 숫자 · 툴팁 · 「전체 데이터 › 용어」가 모두 이 파일을 읽는다. 정의를 바꾸면 판(v)과 날짜를 올리고
//   history 에 한 줄 남긴다 — 정의가 바뀐 날 앞뒤 숫자는 ▲▼ 로 견주지 않는다.
//
//   규칙
//   · 주(week) = 서울 시간 월요일 0시 ~ 일요일 24시. 「최근 7일」은 수집 시각에서 7일(서울 날짜 7개).
//   · 기간 비교는 같은 길이끼리 — 이번 주(월~오늘)는 지난주 같은 요일까지와 견준다.
//   · 고객 숫자에서는 늘 뺀다: 내부 계정(직원 · 테스트, 「내부 계정」 설정) · 탈퇴 회원.
//   · 잡음 규칙(내부 화면): 분모 30 미만이면 비율 대신 건수. 30~100 이면 건수와 비율을 같이.
//   · 가림 규칙(학교 · 외부에 내보내는 표): 5명 미만 칸은 「5 미만」, 10명 미만 집단은 0% · 100% 를 쓰지 않는다.
//   · 북극성 v1 → v2: v2(학생이 참여하고 미션 제출 또는 최소 시간을 넘긴 수업)는 수집 2차 뒤 4주 나란히 센 다음 바꾼다.
import type { Source } from "./glossary";

export type MetricKey = "ns_teachers" | "ns_sessions" | "active7" | "soon" | "before" | "cost_active" | "paid_idle"
  | "today_signup" | "today_visit" | "in_class" | "revenue_month" | "convert_cand";
export type Avail = "now" | "later" | "dev";
export interface Metric {
  key: MetricKey; name: string; unit: string;
  /** 무엇을 세나 — 한 줄 */
  how: string;
  /** 분모(비율일 때) */
  per?: string;
  /** 기간 */
  window: string;
  src: Source[];
  /** 늘 빼는 것 외에 더 빼는 것 */
  out?: string;
  /** 누가 정의를 지키나(역할) */
  owner: string;
  avail: Avail;
  v: number; since: string;
  /** 다음 판 — 무엇으로 바뀌나 */
  next?: string;
  north?: boolean;
}

export const ALWAYS_OUT = "내부 계정 · 탈퇴 회원";
export const WEEK_RULE = "주 = 서울 월요일 시작 · 같은 요일까지 견줌";
export const AVAIL_LABEL: Record<Avail, string> = { now: "지금", later: "수집 2차 뒤", dev: "플랫폼 개발 뒤" };
/** 현황(오늘) 숫자 — 10분 묶음이 오기 전에는 새벽 묶음으로 「어제 하루」를 보인다 */
export const TODAY_RULE = "오늘 = 서울 0시부터 · 10분 묶음 전에는 어제 하루";

export const METRICS: Metric[] = [
  {
    key: "ns_teachers", name: "수업 연 선생님", unit: "명", north: true,
    how: "최근 7일에 수업을 1회 이상 연 고객 회원", window: "최근 7일", src: ["AWS DB"],
    owner: "데이터 담당", avail: "now", v: 1, since: "2026-12-17",
    next: "v2: 학생이 들어오고 미션 제출 또는 최소 시간을 넘긴 수업만 (수집 2차 뒤)",
  },
  {
    key: "ns_sessions", name: "주간 수업", unit: "회", north: true,
    how: "고객 회원이 연 수업 수 (클래스 없이 연 수업 포함)", window: "최근 7일 · 주별은 월~일", src: ["AWS DB"],
    out: "종료를 안 누른 수업도 1회로 셈 (시간 계산만 3시간에서 자름)",
    owner: "데이터 담당", avail: "now", v: 1, since: "2026-12-17",
    next: "v2: 검증된 완료 수업 (수집 2차 뒤)",
  },
  {
    key: "active7", name: "최근 7일 접속", unit: "명",
    how: "마지막 로그인이 7일 안인 회원", per: "가입 회원", window: "최근 7일", src: ["AWS DB"],
    owner: "데이터 담당", avail: "now", v: 1, since: "2026-12-17",
  },
  {
    key: "soon", name: "2주 안 만료", unit: "건",
    how: "이용 중이고 만료가 14일 안인 이용권", window: "오늘부터 14일", src: ["AWS DB"],
    owner: "고객 담당", avail: "now", v: 1, since: "2026-12-17",
  },
  {
    key: "before", name: "받고 시작 안 함", unit: "건",
    how: "받고 「사용」을 안 누른 이용권(시작 기한 안)", window: "지금", src: ["AWS DB"],
    owner: "고객 담당", avail: "now", v: 1, since: "2026-12-17",
  },
  {
    key: "cost_active", name: "회원 1명당 월 비용", unit: "원",
    how: "한 달 운영비 ÷ 30일 안에 접속한 회원 (완전배부)", per: "30일 접속 회원", window: "지난달 실제 또는 이번 달 추정", src: ["Vercel", "직접 입력"],
    out: "업무관리 자체 비용", owner: "운영 · 재무 담당", avail: "now", v: 1, since: "2026-12-17",
    next: "사용량 배분 · 한계 원가를 나란히 (수집 2차의 서버 지표 뒤)",
  },
  {
    key: "paid_idle", name: "유료인데 한 달째 미접속", unit: "명",
    how: "이용 중인 유료 이용권이 있는데 30일 넘게 로그인이 없는 회원 (고객 응대 연락 대상)", per: "유료 회원", window: "최근 30일", src: ["AWS DB"],
    owner: "고객 담당", avail: "now", v: 1, since: "2026-12-17",
    next: "v2: 로그인 대신 수업 0회로 (수업 기록이 믿을 만해진 뒤)",
  },
  // ── 현황(오늘) — 2026-12-21 v1.1 ──
  {
    key: "today_signup", name: "오늘 가입", unit: "명",
    how: "가입 시각이 오늘(서울 0시부터)인 고객 회원", window: "오늘 · 10분 묶음 전에는 어제 하루", src: ["AWS DB"],
    owner: "데이터 담당", avail: "now", v: 1, since: "2026-12-21",
    next: "10분 묶음이 오면 오늘 값",
  },
  {
    key: "today_visit", name: "오늘 방문", unit: "명",
    how: "플랫폼 화면을 연 방문자 (Vercel 이 하루 단위로 센 값)", window: "오늘 · 지금은 어제 하루", src: ["Vercel"],
    out: "사람 단위가 아니라 방문자 단위 — 가입 · 수업 흐름에 넣지 않는다",
    owner: "데이터 담당", avail: "now", v: 1, since: "2026-12-21",
  },
  {
    key: "in_class", name: "지금 수업 중", unit: "반",
    how: "시작한 지 3시간 안이고 종료가 없는 수업", window: "지금 · 10분 묶음 전에는 받을 때 열려 있던 수업", src: ["AWS DB"],
    out: "3시간 넘게 종료를 안 누른 수업 (주간 수업 시간 계산과 같은 자름)",
    owner: "데이터 담당", avail: "later", v: 1, since: "2026-12-21",
  },
  {
    key: "revenue_month", name: "이번 달 매출", unit: "원",
    how: "이번 달 1일부터 판매한 이용권 × 가격표 − 카페24 · 결제 수수료 (추정)", window: "이번 달(서울)", src: ["AWS DB", "직접 입력"],
    out: "관리자가 준 유료권은 설정에 따라 · 환불은 아직 모름",
    owner: "운영 · 재무 담당", avail: "now", v: 1, since: "2026-12-21",
    next: "결제 기록(금액 · 시각 · 환불)이 오면 확정 매출로",
  },
  {
    key: "convert_cand", name: "유료 전환 후보", unit: "명",
    how: "무료 이용권으로 이용 중이고 수업을 1회 이상 연, 유료 이용권이 없는 고객 회원", window: "지금", src: ["AWS DB"],
    owner: "고객 담당", avail: "now", v: 1, since: "2026-12-21",
  },
];

export const METRIC: Record<MetricKey, Metric> = Object.fromEntries(METRICS.map((m) => [m.key, m])) as Record<MetricKey, Metric>;

/** 정의를 바꾼 기록 — 새 줄은 위에 */
export const HISTORY: { on: string; what: string }[] = [
  { on: "2026-12-21", what: "v1.1 현황(오늘) 숫자 다섯 추가 — 오늘 가입 · 오늘 방문 · 지금 수업 중 · 이번 달 매출(추정) · 유료 전환 후보" },
  { on: "2026-12-17", what: "v1 처음 정함 · 북극성 v1 = 수업 연 선생님 + 주간 수업" },
];

/** 서울 날짜(YYYY-MM-DD)의 그 주 월요일 */
export function weekStart(d: string): string {
  const t = Date.parse(`${d}T00:00:00Z`);
  const dow = (new Date(t).getUTCDay() + 6) % 7; // 월 0 … 일 6
  return new Date(t - dow * 86_400_000).toISOString().slice(0, 10);
}
