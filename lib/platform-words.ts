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
  /** 탈퇴 회원 — 받을 때 이름 · 이메일 · 학교를 지우고(최소 보관) 내부 계정이었는지만 남긴다 */
  gone?: "internal" | "customer";
  /** 이메일 도메인(예: gmail.com) — 이름 · 이메일을 남기지 않아도 「도메인」 규칙이 돌게 (2026-12-17 국외 보관 줄이기) */
  dom?: string;
  /** 이메일 열쇠 해시(서버 비밀로 만든 HMAC 앞 32자) — 「직원 이메일」 · 상담 연결을 원문 없이 맞춘다 */
  eh?: string;
  /** 받을 때 이름 · 이메일 앞글자 규칙에 걸린 이유 — 원문을 안 남기니 그때 판정을 둔다(규칙을 바꾸면 다음 수집부터) */
  np?: string;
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
/** 사람별 날짜 활동(수집 v1.1) — 하루 접속 · 수업 숫자에서 내부 계정을 빼려면 사람 단위가 필요하다 */
export interface PfActivity { d: string; u: number; logins: number; sessions: number; minutes: number }
export interface PfBundle {
  v: 1; takenAt: string; db?: string;
  users: PfUser[]; passes: PfPass[]; classes: PfClass[]; kits: PfKit[]; daily: PfDay[];
  /** 없으면(옛 수집기) 하루 접속 · 수업 숫자는 수집 숫자 그대로 쓴다 */
  activity?: PfActivity[] | null;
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
//   관리자가 정한다(config: platform_internal) — 규칙(도메인 · 학교 · 이름 · 계정 앞글자) + 사람 하나하나.
//   이름은 직원 이름(한글 · 영문)이라 저장소가 아니라 DB 설정에만 둔다.
export interface PfInternal {
  domains: string[]; ids: number[];
  /** 학교 · 기관 이름에 이 글자가 들어가면 (예: 로보다인초등학교) */
  schools?: string[];
  /** 직원 이름 — 한글은 그대로, 영문은 순서 · 철자가 조금 달라도 같은 사람으로 본다 */
  names?: string[];
  /** 이메일 앞부분이나 이름이 이 글자로 시작하면 (예: teacher01 …) */
  prefixes?: string[];
  /** 규칙에는 걸리지만 실제 고객인 사람 (관리자가 「고객으로 되돌리기」) */
  keepIds?: number[];
  /** 직원 · 테스트 계정 이메일 — 정확히 이 주소. 관리자에게만 내려간다(다른 사람에게는 ids 로 바꿔 보낸다) */
  emails?: string[];
  /** (화면용 · 관리자) 직원 이메일 → 그 이메일의 회원 번호 — 원문 없이 서버가 해시로 맞춘 것 */
  emailIds?: Record<string, number[]>;
  /** 마지막으로 바꾼 때 — 이 뒤에 센 숫자끼리만 ▲▼ 비교한다(기준이 다르면 사람이 빠진 것이 「줄었다」로 보이니까) */
  changedAt?: string;
}
export const DEFAULT_INTERNAL: PfInternal = { domains: ["robodyne.co.kr"], ids: [], schools: [], names: [], prefixes: [], keepIds: [], emails: [] };

const letters = (v: string) => v.toLowerCase().replace(/[^a-z가-힣0-9]/g, "");
function editDist(a: string, b: string): number {
  const d = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = d[0]; d[0] = i;
    for (let j = 1; j <= b.length; j++) { const t = d[j]; d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = t; }
  }
  return d[b.length];
}
/**
 * 영문 이름 — 단어 순서는 무시(Kwon Junghyuk = JungHyeock Kwon). 단어마다 비교해서
 * 성(3글자 이하)은 2글자(Jo · Cho), 4~5글자는 1글자, 긴 이름은 길이의 40% 까지만 철자가 달라도 같은 사람으로 본다.
 */
function sameName(name: string, pattern: string): boolean {
  if (/[가-힣]/.test(pattern)) return letters(name) === letters(pattern);
  const toks = (v: string) => v.toLowerCase().split(/[^a-z]+/).filter(Boolean);
  const want = toks(pattern), have0 = toks(name);
  if (!want.length || !have0.length) return false;
  // 「Jung Hyeock」처럼 이름이 둘로 갈라진 경우도 본다
  const have = [...have0, ...have0.slice(1).map((t, i) => have0[i] + t)];
  const tol = (w: string) => (w.length <= 3 ? 2 : w.length <= 5 ? 1 : Math.floor(w.length * 0.4));
  const used = new Set<number>();
  return want.every((w) => {
    const i = have.findIndex((h, j) => !used.has(j) && editDist(h, w) <= tol(w));
    if (i < 0) return false;
    used.add(i); return true;
  });
}
/** 내부로 보는 이유 — 아니면 null */
export function internalReason(u: PfUser, cfg: PfInternal): string | null {
  if (u.staff) return "플랫폼 관리자";
  if (u.gone) return u.gone === "internal" ? "탈퇴 전 내부 계정" : null;
  if (cfg.ids.includes(u.id)) return "직접 표시";
  if (cfg.keepIds?.includes(u.id)) return null;
  if (u.np) return u.np;
  if (u.email && (cfg.emails ?? []).includes(u.email.trim().toLowerCase())) return "직원 이메일";
  const dom = u.dom ?? u.email.split("@")[1]?.toLowerCase() ?? "";
  if (dom && cfg.domains.some((d) => dom === d || dom.endsWith(`.${d}`))) return "이메일 도메인";
  const sc = letters(u.school);
  if (sc && (cfg.schools ?? []).some((s) => letters(s) && sc.includes(letters(s)))) return "테스트 학교 · 기관";
  const local = letters(u.email.split("@")[0] ?? ""), nm = letters(u.name);
  if ((cfg.prefixes ?? []).some((p) => letters(p) && (local.startsWith(letters(p)) || nm.startsWith(letters(p))))) return "테스트 계정 이름";
  if (u.name && (cfg.names ?? []).some((p) => sameName(u.name, p))) return "직원 이름";
  return null;
}
export const isInternal = (u: PfUser, cfg: PfInternal): boolean => internalReason(u, cfg) !== null;

/** 이름 · 이메일 앞글자 규칙만 — 받을 때 한 번 판정해 np 로 남긴다(원문은 버림) */
export function personalRuleHit(u: PfUser, cfg: PfInternal): string | null {
  const local = letters(u.email.split("@")[0] ?? ""), nm = letters(u.name);
  if ((cfg.prefixes ?? []).some((p) => letters(p) && (local.startsWith(letters(p)) || nm.startsWith(letters(p))))) return "테스트 계정 이름";
  if (u.name && (cfg.names ?? []).some((p) => sameName(u.name, p))) return "직원 이름";
  return null;
}

/** 화면에 부르는 이름 — 이름을 남기지 않으니 회원 번호로 (옛 자료에 이름이 있으면 그대로) */
export const pfLabel = (u: Pick<PfUser, "id" | "name"> | null | undefined) => (u ? u.name || `회원 #${u.id}` : "—");

/**
 * 고객만의 날짜별 숫자 — 내부 계정(직원 · 테스트)을 뺀다.
 *  · 가입 · 이용권 지급은 사람별 자료(users · passes)로 다시 센다 — 늘 정확하다.
 *  · 접속 · 로그인 · 수업 · 수업한 사람 · 수업 시간은 사람별 날짜 활동(activity, 수집 v1.1)이 있을 때만 다시 센다.
 *    없으면 수집 숫자 그대로(내부 계정 포함)다 — 화면이 「수집기 업데이트 뒤 빠집니다」라고 알린다.
 */
export function customerDaily(daily: PfDay[], users: PfUser[], passes: PfPass[], cfg: PfInternal, activity: PfActivity[] | null): PfDay[] {
  const inside = new Set(users.filter((u) => isInternal(u, cfg)).map((u) => u.id));
  const known = new Set(users.map((u) => u.id));
  const sign = new Map<string, number>(), pass = new Map<string, number>();
  const add = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + 1);
  for (const u of users) if (!inside.has(u.id)) add(sign, seoulDate(u.createdAt));
  for (const p of passes) if (p.grantedAt && known.has(p.userId) && !inside.has(p.userId)) add(pass, seoulDate(p.grantedAt));
  type Acc = { active: Set<number>; logins: number; sessions: number; teachers: Set<number>; minutes: number };
  let act: Map<string, Acc> | null = null;
  if (activity && activity.length) {
    act = new Map();
    for (const a of activity) {
      if (inside.has(a.u)) continue;
      const x = act.get(a.d) ?? { active: new Set<number>(), logins: 0, sessions: 0, teachers: new Set<number>(), minutes: 0 };
      if (a.logins > 0) { x.active.add(a.u); x.logins += a.logins; }
      if (a.sessions > 0) { x.teachers.add(a.u); x.sessions += a.sessions; x.minutes += a.minutes; }
      act.set(a.d, x);
    }
  }
  return daily.map((d) => {
    const base: PfDay = { ...d, signups: sign.get(d.d) ?? 0, passes: pass.get(d.d) ?? 0 };
    if (!act) return base;
    const a = act.get(d.d);
    return { ...base, active: a?.active.size ?? 0, logins: a?.logins ?? 0, sessions: a?.sessions ?? 0, teachers: a?.teachers.size ?? 0, minutes: a?.minutes ?? 0 };
  });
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
