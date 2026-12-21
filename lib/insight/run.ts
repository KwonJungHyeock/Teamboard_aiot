// 수업 실행 흐름 — 가입한 선생님이 실제 수업까지 어디서 끊기나.
//   단계는 앞 단계를 모두 지나야 다음으로 센다(줄 세우기) → 단계 사이 줄어든 만큼이 「거기서 멈춘 사람」.
//   아직 수집하지 않는 단계(학생 들어옴 · 수집 1.1 전 꾸준히)는 pending 으로 두고 사슬에서 건너뛴다.
//   내부 계정 · 탈퇴는 뺀다. 선생님 = 교사 · 강사 · 기관 계정, 또는 클래스 · 수업을 한 번이라도 연 사람.
import { isInternal, type PfActivity, type PfClass, type PfInternal, type PfPass, type PfUser } from "./words";

const DAY = 86_400_000;
export type RunKey = "signup" | "pass" | "start" | "class" | "chapter" | "session" | "student" | "repeat" | "steady";
export interface RunStep { key: RunKey; no: number; label: string; hint: string; n: number | null; days: number | null; pending?: string }
export interface RunPerson { id: number; name: string; email: string; school: string; signedAt: string; lastLoginAt: string | null }
export interface RunModel { steps: RunStep[]; stopped: Partial<Record<RunKey, RunPerson[]>>; skipped: number; worst: RunKey | null }

const STEP_META: { key: RunKey; label: string; hint: string }[] = [
  { key: "signup", label: "가입", hint: "선생님 · 강사 · 기관 계정" },
  { key: "pass", label: "이용권 받음", hint: "무료권 · 구매 · 지급" },
  { key: "start", label: "이용권 시작", hint: "「사용」을 누름" },
  { key: "class", label: "클래스 만듦", hint: "첫 클래스" },
  { key: "chapter", label: "챕터 고름", hint: "클래스에 챕터 선택" },
  { key: "session", label: "첫 수업", hint: "수업을 한 번 엶" },
  { key: "student", label: "학생 들어옴", hint: "학생 1명 이상 접속" },
  { key: "repeat", label: "다시 수업", hint: "수업 2회 이상" },
  { key: "steady", label: "꾸준히", hint: "최근 4주 중 3주 수업" },
];

const TEACHER = new Set(["teacher", "instructor", "public_org"]);
/** 수업을 여는 쪽 계정 — 선생님 · 강사 · 기관, 또는 이미 클래스 · 수업이 있는 사람(흐름 줄기도 같은 범위) */
export const opensClass = (u: PfUser) => TEACHER.has(u.accountType) || u.classes > 0 || u.sAll > 0;
const t = (v: string | null | undefined) => (v ? Date.parse(v) : NaN);
const median = (xs: number[]) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

export function runModel(x: { users: PfUser[]; passes: PfPass[]; classes: PfClass[]; internal: PfInternal; activity?: PfActivity[] | null; now: number }): RunModel {
  const people = x.users.filter((u) => !u.deletedAt && !isInternal(u, x.internal) && opensClass(u));
  const passBy = new Map<number, PfPass[]>(), classBy = new Map<number, PfClass[]>();
  for (const p of x.passes) passBy.set(p.userId, [...(passBy.get(p.userId) ?? []), p]);
  for (const c of x.classes) classBy.set(c.teacherId, [...(classBy.get(c.teacherId) ?? []), c]);
  // 꾸준히 — 최근 28일을 7일씩 4칸, 수업 연 칸이 3칸 이상
  const weeks = new Map<number, Set<number>>();
  if (x.activity) for (const a of x.activity) {
    const ago = Math.floor((x.now - t(a.d)) / (7 * DAY));
    if (a.sessions > 0 && ago >= 0 && ago < 4) weeks.set(a.u, (weeks.get(a.u) ?? new Set()).add(ago));
  }
  const has: Record<RunKey, ((u: PfUser) => boolean) | null> = {
    signup: () => true,
    pass: (u) => (passBy.get(u.id) ?? []).length > 0,
    start: (u) => (passBy.get(u.id) ?? []).some((p) => !!p.startsAt),
    class: (u) => (classBy.get(u.id) ?? []).length > 0,
    chapter: (u) => (classBy.get(u.id) ?? []).some((c) => c.chSel > 0),
    session: (u) => u.sAll > 0,
    student: null, // 수집 2차
    repeat: (u) => u.sAll >= 2,
    steady: x.activity ? (u) => (weeks.get(u.id)?.size ?? 0) >= 3 : null,
  };
  const live = STEP_META.filter((m) => has[m.key]);
  const level = new Map<number, number>(); // 사슬에서 몇 번째까지 왔나
  let skipped = 0;
  for (const u of people) {
    let k = 0; while (k < live.length && has[live[k].key]!(u)) k++;
    level.set(u.id, k);
    if (k < live.length && live.slice(k + 1).some((m) => has[m.key]!(u))) skipped++;
  }
  // 단계 사이 걸린 날(중앙값) — 날짜가 있는 단계만
  const first = (xs: (string | null)[]) => Math.min(...xs.map(t).filter((v) => !isNaN(v)));
  const gap = (u: PfUser, k: RunKey): number | null => {
    const ps = passBy.get(u.id) ?? [], cs = classBy.get(u.id) ?? [];
    const g = k === "pass" ? first(ps.map((p) => p.grantedAt)) - t(u.createdAt)
      : k === "start" ? first(ps.map((p) => p.startsAt)) - first(ps.map((p) => p.grantedAt))
      : k === "class" ? first(cs.map((c) => c.createdAt)) - Math.max(t(u.createdAt), first(ps.map((p) => p.startsAt)) || 0)
      : NaN;
    return isFinite(g) ? Math.max(0, g / DAY) : null;
  };
  const steps: RunStep[] = STEP_META.map((m, i) => {
    const idx = live.findIndex((l) => l.key === m.key);
    if (idx < 0) return { key: m.key, no: i + 1, label: m.label, hint: m.hint, n: null, days: null, pending: m.key === "steady" ? "수집 1.1 적용 후" : "수집 2차 후" };
    const inStep = people.filter((u) => level.get(u.id)! > idx);
    const d = median(inStep.map((u) => gap(u, m.key)).filter((v): v is number => v !== null));
    return { key: m.key, no: i + 1, label: m.label, hint: m.hint, n: inStep.length, days: d === null ? null : Math.round(d * 10) / 10 };
  });
  const stopped: RunModel["stopped"] = {};
  live.forEach((m, idx) => {
    if (idx === 0) return;
    stopped[m.key] = people.filter((u) => level.get(u.id) === idx).map((u) => ({
      id: u.id, name: u.name, email: u.email, school: u.school, signedAt: u.createdAt, lastLoginAt: u.lastLoginAt,
    })).sort((a, b) => t(b.signedAt) - t(a.signedAt));
  });
  return { steps, stopped, skipped, worst: worstStep(steps) };
}

/** 가장 많이 끊긴 곳 — 앞 단계 대비 남는 비율이 가장 낮은 단계(앞 단계가 5명 이상일 때만) */
export function worstStep(steps: RunStep[]): RunKey | null {
  let best: { k: RunKey; r: number } | null = null;
  let prev: number | null = null;
  for (const s of steps) {
    if (s.n === null) continue;
    if (prev !== null && prev >= 5) { const r = s.n / prev; if (!best || r < best.r) best = { k: s.key, r }; }
    prev = s.n;
  }
  return best?.k ?? null;
}
