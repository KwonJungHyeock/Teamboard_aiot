// 플랫폼 현황 (0054) — 화면과 서버가 같이 쓰는 낱말 · 규칙 한 곳.
//   · 수집 묶음(형식 v1)의 모양
//   · 이용권 상태 · 클래스 활성지수 계산 — 화면과 저장(추이)이 같은 식을 써야 숫자가 안 어긋난다
//   · 플랫폼 코드값 → 사람 말

export interface PfUser {
  id: number; name: string; email: string; school: string; accountType: string; schoolLevel: string; orgType: string;
  staff: boolean; createdAt: string; activatedAt: string | null; suspendedAt: string | null; deletedAt: string | null;
  marketing: boolean; lastLoginAt: string | null; logins30: number; loginsAll: number; loginMethods: string[];
  /** 이 사람이 연 수업(클래스 없이 연 것 포함) */
  s7: number; s14: number; s30: number; sAll: number; lastSessionAt: string | null; classes: number;
}
export interface PfPass {
  id: number; userId: number; kitId: number; plan: string; kind: string; source: string; isActive: boolean;
  grantedAt: string | null; startsAt: string | null; expiresAt: string | null; activateBy: string | null;
  durationDays: number | null; capacity: number | null; endReason: string;
}
export interface PfClass {
  id: number; teacherId: number; kitId: number; name: string; school: string; capacity: number | null;
  createdAt: string; archivedAt: string | null; lastActivityAt: string | null;
  s7: number; s14: number; s30: number; sAll: number; lastSessionAt: string | null; chSel: number; chDone: number;
}
export interface PfKit { id: number; name: string; category: string; status: string; published: boolean; s7: number; s30: number; sAll: number; teachers30: number }
export interface PfDay { d: string; signups: number; active: number; logins: number; sessions: number; teachers: number; minutes: number; passes: number }
export interface PfBundle {
  v: 1; takenAt: string; db?: string;
  users: PfUser[]; passes: PfPass[]; classes: PfClass[]; kits: PfKit[]; daily: PfDay[];
  inquiries?: { total: number; open: number };
  quality?: { openSessions: number; longSessions: number; medianMinutes: number | null };
}

export const ACCOUNT_TYPES: Record<string, string> = {
  teacher: "교사", instructor: "강사", student: "학생", individual: "개인", parent: "학부모", public_org: "기관",
};
export const SCHOOL_LEVELS: Record<string, string> = { elementary: "초등", middle: "중등", high: "고등", university: "대학" };
export const PASS_SOURCES: Record<string, string> = {
  promo_signup: "가입 무료권", admin_grant: "관리자 지급", purchase: "구매", trial: "체험", promo_purchase: "구매 사은",
};
export const LOGIN_METHODS: Record<string, string> = { google: "구글", kakao: "카카오", naver: "네이버", password: "이메일" };
export const typeLabel = (v: string) => ACCOUNT_TYPES[v] ?? (v || "미정");
export const levelLabel = (v: string) => SCHOOL_LEVELS[v] ?? "";
export const sourceLabel = (v: string) => PASS_SOURCES[v] ?? (v || "기타");

const DAY = 86_400_000;
const t = (v: string | null | undefined) => (v ? new Date(v).getTime() : NaN);

/** 이용권 상태 — 시작 전 · 이용 중 · 곧 만료(14일) · 만료 · 시작 안 함 · 종료 */
export type PassState = "before" | "live" | "soon" | "expired" | "missed" | "ended";
export const PASS_STATE_LABEL: Record<PassState, string> = {
  before: "시작 전", live: "이용 중", soon: "곧 만료", expired: "만료", missed: "시작 안 하고 지남", ended: "종료",
};
export function passState(p: PfPass, now = Date.now()): PassState {
  if (!p.isActive) return "ended";
  if (!p.startsAt && p.activateBy) return t(p.activateBy) < now ? "missed" : "before";
  if (p.expiresAt && t(p.expiresAt) <= now) return "expired";
  if (p.expiresAt && t(p.expiresAt) - now <= 14 * DAY) return "soon";
  return "live";
}
export const isPaid = (p: PfPass) => p.kind === "paid" || p.source === "purchase";
export const passLive = (s: PassState) => s === "live" || s === "soon";

/**
 * 클래스 활성지수 0–100 — 플랫폼 DB 에 이 칸은 없어서 여기서 계산한다.
 *   최근성 40 : 마지막 활동(수업 · 진도)이 3일 안 40 · 7일 30 · 14일 20 · 30일 10
 *   수업 횟수 40 : 최근 14일 수업 × 4 (10회면 만점)
 *   진도 20 : 고른 챕터 중 끝낸 비율
 * 보관한 클래스는 0.
 */
export function classScore(c: PfClass, now = Date.now()): number {
  if (c.archivedAt) return 0;
  const last = Math.max(t(c.lastActivityAt) || 0, t(c.lastSessionAt) || 0);
  const ago = last ? (now - last) / DAY : Infinity;
  const recent = ago <= 3 ? 40 : ago <= 7 ? 30 : ago <= 14 ? 20 : ago <= 30 ? 10 : 0;
  const busy = Math.min(c.s14, 10) * 4;
  const prog = c.chSel > 0 ? Math.round(Math.min(c.chDone / c.chSel, 1) * 20) : 0;
  return recent + busy + prog;
}
/**
 * 고객 활성지수 0–100 — 수업의 7할이 클래스 없이 열려서(2026-12 덤프) 클래스만 보면 놓친다. 사람 기준으로도 센다.
 *   최근성 40 : 마지막 접속 · 수업이 3일 안 40 · 7일 30 · 14일 20 · 30일 10
 *   수업 횟수 40 : 최근 14일 수업 × 4 (10회면 만점)
 *   접속 20 : 최근 30일 접속 × 2 (10번이면 만점)
 */
export function userScore(u: PfUser, now = Date.now()): number {
  if (u.deletedAt) return 0;
  const last = Math.max(t(u.lastLoginAt) || 0, t(u.lastSessionAt) || 0);
  const ago = last ? (now - last) / DAY : Infinity;
  const recent = ago <= 3 ? 40 : ago <= 7 ? 30 : ago <= 14 ? 20 : ago <= 30 ? 10 : 0;
  return recent + Math.min(u.s14, 10) * 4 + Math.min(u.logins30, 10) * 2;
}
export const userTier = (score: number): ClassTier => (score >= 60 ? "hot" : score >= 25 ? "warm" : "cold");

export type ClassTier = "hot" | "warm" | "cold" | "archived";
export const TIER_LABEL: Record<ClassTier, string> = { hot: "활발", warm: "보통", cold: "잠듦", archived: "보관" };
export const classTier = (c: PfClass, score: number): ClassTier =>
  c.archivedAt ? "archived" : score >= 60 ? "hot" : score >= 25 ? "warm" : "cold";

/** 이메일 가리기 — ab***@gmail.com */
export function maskEmail(e: string): string {
  const [id, dom] = e.split("@");
  if (!dom) return e ? `${e.slice(0, 2)}***` : "";
  return `${id.slice(0, Math.min(2, id.length))}***@${dom}`;
}

/** 서울 날짜(YYYY-MM-DD) */
export const seoulDate = (v: string | number | Date) =>
  new Date(new Date(v).getTime() + 9 * 3_600_000).toISOString().slice(0, 10);

// ── 내부 계정 — 우리 팀 · 테스트 계정은 고객 숫자에서 뺀다 ──────────────
//   관리자가 정한다(config: platform_internal). 이메일 도메인 · 사람 하나하나
export interface PfInternal { domains: string[]; ids: number[] }
export const DEFAULT_INTERNAL: PfInternal = { domains: ["robodyne.co.kr"], ids: [] };
export function isInternal(u: PfUser, cfg: PfInternal): boolean {
  if (u.staff || cfg.ids.includes(u.id)) return true;
  const dom = u.email.split("@")[1]?.toLowerCase() ?? "";
  return !!dom && cfg.domains.some((d) => dom === d || dom.endsWith(`.${d}`));
}

/** 「최근 7일」 = 오늘 포함 서울 날짜 7일. 타일 · 목록 · 저장이 같은 식을 쓴다 */
export const inLast7 = (iso: string, now: number) => seoulDate(iso) >= seoulDate(now - 6 * DAY);

/** 한눈에 숫자 — 받을 때 저장(지난 수집과 비교)하고, 화면도 같은 식으로 센다 */
export function summarize(b: { users: PfUser[]; passes: PfPass[]; classes: PfClass[]; daily: PfDay[] }, cfg: PfInternal, now: number) {
  const people = b.users.filter((u) => !u.deletedAt && !isInternal(u, cfg));
  const ids = new Set(people.map((u) => u.id));
  const states = b.passes.filter((p) => ids.has(p.userId)).map((p) => ({ p, s: passState(p, now) }));
  const seen = (u: PfUser, days: number) => !!u.lastLoginAt && now - Date.parse(u.lastLoginAt) <= days * DAY;
  return {
    users: people.length,
    signups7: people.filter((u) => inLast7(u.createdAt, now)).length,
    active7: people.filter((u) => seen(u, 7)).length,
    active30: people.filter((u) => seen(u, 30)).length,
    passLive: states.filter((x) => passLive(x.s)).length,
    paidLive: states.filter((x) => passLive(x.s) && isPaid(x.p)).length,
    soon: states.filter((x) => x.s === "soon").length,
    before: states.filter((x) => x.s === "before").length,
    hot: people.filter((u) => userScore(u, now) >= 60).length,
    hotClasses: b.classes.filter((c) => ids.has(c.teacherId) && classScore(c, now) >= 60).length,
    sessions7: b.daily.slice(-7).reduce((a, d) => a + d.sessions, 0),
  };
}
export type PfTotals = ReturnType<typeof summarize>;
