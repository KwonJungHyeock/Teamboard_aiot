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
import type { Source } from "@/components/ed/charts";

export type MetricKey = "ns_teachers" | "ns_sessions" | "active7" | "soon" | "before" | "cost_active" | "paid_idle";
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
];

export const METRIC: Record<MetricKey, Metric> = Object.fromEntries(METRICS.map((m) => [m.key, m])) as Record<MetricKey, Metric>;

/** 정의를 바꾼 기록 — 새 줄은 위에 */
export const HISTORY: { on: string; what: string }[] = [
  { on: "2026-12-17", what: "v1 처음 정함 · 북극성 v1 = 수업 연 선생님 + 주간 수업" },
];

/** 서울 날짜(YYYY-MM-DD)의 그 주 월요일 */
export function weekStart(d: string): string {
  const t = Date.parse(`${d}T00:00:00Z`);
  const dow = (new Date(t).getUTCDay() + 6) % 7; // 월 0 … 일 6
  return new Date(t - dow * 86_400_000).toISOString().slice(0, 10);
}
