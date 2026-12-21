"use client";

// 화면들이 같이 쓰는 데이터 — 업무 · 수정 요청 · 고르는 목록(사람 · 카테고리 · 목표).
// 쓰기는 기존 API 그대로(`/api/tasks`, `/api/tasks/:id`) — 새 규칙 없음.
import { useCallback, useEffect, useState } from "react";
import { catColor, todayKst, type EdTask } from "@/lib/core/rules";
import type { ComboOpt } from "./Combo";
import { api, emitChanged, useOnChanged } from "./ui";

export interface Person { id: number; name: string }
export interface Area { id: number; name: string }
export interface GoalLite { id: number; title: string; periodType: string; parentId: number | null; scope?: string; ownerId?: number | null }
export interface Meta { me: Person & { lead?: boolean }; people: Person[]; areas: Area[]; goals: GoalLite[]; team?: { order: number[]; hidden: number[] } }
/** 담당 거르기에 보일 사람 — 팀 소개 「사람 정하기」 순서, 숨긴 사람(관리 계정 등)은 뺀다. 나는 늘 맨 앞 */
export function teamPeople(m: Meta | null): Person[] {
  if (!m) return [];
  const hidden = new Set(m.team?.hidden ?? []), order = m.team?.order ?? [];
  const rank = (id: number) => (id === m.me.id ? -1 : order.includes(id) ? order.indexOf(id) : order.length);
  return m.people.filter((p) => p.id === m.me.id || !hidden.has(p.id)).sort((a, b) => rank(a.id) - rank(b.id) || a.id - b.id);
}
/** 고르는 목록(담당 · 참석자 · 사람 바꾸기) — 숨긴 사람은 빼되, 지금 골라 둔 사람은 남긴다(값이 빈칸으로 보이지 않게) */
export function pickPeople(m: Meta | null, keep: readonly (number | null | undefined)[] = []): Person[] {
  if (!m) return [];
  const base = teamPeople(m), ids = new Set(base.map((p) => p.id));
  return [...base, ...m.people.filter((p) => keep.includes(p.id) && !ids.has(p.id))];
}
export interface Revision { id: number; taskId: number; requesterId: number; requesterName: string; memo: string; createdAt: string }

let metaCache: Promise<Meta> | null = null;
const metaSubs = new Set<(m: Meta) => void>();
const loadMeta = () => (metaCache ??= api<Meta>("/api/ed/meta").catch((e) => { metaCache = null; throw e; }));
export function useMeta(): Meta | null {
  const [m, setM] = useState<Meta | null>(null);
  useEffect(() => {
    metaSubs.add(setM);
    loadMeta().then(setM).catch(() => {});
    return () => { metaSubs.delete(setM); };
  }, []);
  return m;
}
/**
 * 열린 수정 요청 — 같은 순간에 여러 곳(업무 목록 · 업무 서랍)이 물으면 한 번만 묻는다.
 * 끝난 뒤에는 기억하지 않는다(다음에 물으면 새로 읽는다 — 오래된 값을 보여 주지 않게).
 */
let revFlight: Promise<Revision[]> | null = null;
export function loadRevisions(): Promise<Revision[]> {
  revFlight ??= api<{ revisions: Revision[] }>("/api/revisions").then((r) => r.revisions).catch(() => [] as Revision[])
    .finally(() => { revFlight = null; });
  return revFlight;
}
/**
 * 받은 업무 요청(대기) 수 — 머리 메뉴 · 홈이 같이 묻는다. 겹치는 물음은 하나로, 15초 안이면 받은 값을 쓴다(2026-12).
 * `fresh` 면(내가 무엇을 바꿨을 때) 새로 묻는다.
 */
let reqFlight: Promise<number> | null = null, reqAt = 0, reqVal = 0;
export function loadRequestCount(fresh = false): Promise<number> {
  if (!fresh && !reqFlight && Date.now() - reqAt < 15000) return Promise.resolve(reqVal);
  reqFlight ??= fetch("/api/ed/requests?count=1", { cache: "no-store" })
    .then((r) => (r.ok ? r.json() : null)).then((d) => { reqVal = Number(d?.pending ?? 0); reqAt = Date.now(); return reqVal; })
    .catch(() => reqVal).finally(() => { reqFlight = null; });
  return reqFlight;
}

/**
 * 업무 목록 — 화면을 옮겨도 직전에 받은 목록을 먼저 보여 주고, 새 목록은 뒤에서 받아 바꿔 끼운다(2026-12).
 * 같은 주소를 동시에 물으면 한 번만 묻는다.
 */
const taskCache = new Map<string, { tasks: EdTask[]; rev: Revision[]; trunc: boolean }>();
const taskFlight = new Map<string, Promise<{ tasks: EdTask[]; truncated?: boolean }>>();
function fetchTasks(url: string): Promise<{ tasks: EdTask[]; truncated?: boolean }> {
  let f = taskFlight.get(url);
  if (!f) {
    f = api<{ tasks: EdTask[]; truncated?: boolean }>(url).finally(() => taskFlight.delete(url));
    taskFlight.set(url, f);
  }
  return f;
}
function tasksQs(query: string, allDone: boolean, extra: string): string {
  const p = new URLSearchParams(query.replace(/^\?/, ""));
  if (!allDone && !p.has("parent")) p.set("doneDays", String(DONE_DAYS));
  new URLSearchParams(extra).forEach((v, k) => p.set(k, v));
  const s = p.toString();
  return s ? `?${s}` : "";
}

/** 카테고리 · 목표를 만들거나 지운 뒤 — 고르는 목록을 쓰는 모든 화면에 새 목록을 돌린다 */
export async function refreshMeta(): Promise<Meta> {
  metaCache = null;
  const m = await loadMeta();
  metaSubs.forEach((f) => f(m));
  return m;
}

// ── 카테고리 · 목표 — 고르거나 적기(Combo)가 같이 쓴다. 등록 창 · 드로어가 같은 규칙 ──
/** 카테고리 고르기 목록. 「기타」는 지울 수 없다(서버도 막는다) */
export const areaOpts = (m: Meta | null): ComboOpt[] =>
  (m?.areas ?? []).map((a) => ({ id: a.id, label: a.name, dot: catColor(a.name), removable: a.name !== "기타" }));
/** 새 카테고리 — 만든 id */
export async function makeArea(name: string): Promise<number> {
  const { area } = await api<{ area: { id: number } }>("/api/ed/areas", { method: "POST", body: { name } });
  await refreshMeta(); emitChanged();
  return area.id;
}
/** 카테고리 지우기 — 물어보고, 그 업무는 기타로. 알림 문구를 돌려준다(취소면 null) */
export async function dropArea(a: { id: number; label: string }): Promise<string | null> {
  if (!window.confirm(`「${a.label}」 카테고리를 지울까요?\n이 카테고리의 업무는 「기타」로 옮겨집니다.`)) return null;
  const r = await api<{ moved: number }>(`/api/ed/areas?id=${a.id}`, { method: "DELETE" });
  await refreshMeta(); emitChanged();
  return r.moved ? `지웠습니다 · 업무 ${r.moved}건 → 기타` : "지웠습니다";
}
/** 목표 고르기 목록 — 개인 업무면 내 개인 목표만(서버 규칙과 같다). 연간 목표는 업무에 직접 안 붙인다 */
export function goalOpts(m: Meta | null, personal: boolean): ComboOpt[] {
  if (!m) return [];
  const canDrop = (g: GoalLite) => (g.scope === "personal" ? g.ownerId === m.me.id : !!m.me.lead);
  return m.goals.filter((g) => g.periodType !== "year" && (!personal || g.scope === "personal"))
    .map((g) => ({ id: g.id, label: g.title, removable: canDrop(g) }));
}
/** 목표를 새로 만들 수 있는가 — 개인 목표는 누구나, 팀 목표는 팀장 */
export const canMakeGoal = (m: Meta | null, personal: boolean) => personal || !!m?.me.lead;
/** 새 목표 — 이번 달 월 목표로 만든다(기간 · 상위는 목표 화면에서 정리) */
export async function makeGoal(title: string, personal: boolean): Promise<number> {
  const { goal } = await api<{ goal: { id: number } }>("/api/goals", { method: "POST", body: { title, scope: personal ? "personal" : "team", periodType: "month", periodStart: `${todayKst().slice(0, 7)}-01` } });
  await refreshMeta(); emitChanged();
  return goal.id;
}
/** 목표 지우기(보관) — 물어보고. 지웠으면 true */
export async function dropGoal(g: { id: number; label: string }): Promise<boolean> {
  if (!window.confirm(`「${g.label}」 목표를 지울까요?\n붙어 있던 업무는 그대로 남고, 목표 화면 보관함에서 되살릴 수 있습니다.`)) return false;
  await api(`/api/goals/${g.id}`, { method: "PUT", body: { isActive: false } });
  await refreshMeta(); emitChanged();
  return true;
}

/** 완료한 지 이만큼 지난 업무는 목록에 기본으로 받지 않는다(점검 2026-12). 「모두 보기」는 `allDone` */
export const DONE_DAYS = 60;

/**
 * 모든 업무(하위 포함) + 열린 수정 요청. `ed:changed` 가 오면 다시 읽는다.
 *   · 바뀐 업무 번호가 실려 오면(`taskIds`) 그 업무만 다시 받아 끼운다 — 한 칸 고칠 때 전체를 다시 받지 않는다.
 *   · 오래된 완료 업무는 기본으로 받지 않는다(`allDone` 이면 모두).
 */
export function useTasks(query = "", opts?: { allDone?: boolean }): {
  tasks: EdTask[] | null; revisions: Revision[]; truncated: boolean; reload: () => Promise<void>; setTasks: React.Dispatch<React.SetStateAction<EdTask[] | null>>;
} {
  const allDone = !!opts?.allDone;
  const key = `/api/tasks${tasksQs(query, allDone, "")}`;
  const [tasks, setTasks] = useState<EdTask[] | null>(() => taskCache.get(key)?.tasks ?? null);
  const [revisions, setRev] = useState<Revision[]>(() => taskCache.get(key)?.rev ?? []);
  const [truncated, setTrunc] = useState(() => taskCache.get(key)?.trunc ?? false);
  const qs = useCallback((extra: string) => tasksQs(query, allDone, extra), [query, allDone]);
  const reload = useCallback(async () => {
    const [t, r] = await Promise.all([fetchTasks(`/api/tasks${qs("")}`), loadRevisions()]);
    setTasks(t.tasks); setRev(r); setTrunc(!!t.truncated);
  }, [qs]);
  // 지금 보이는 목록을 기억해 둔다 — 고친 것(드로어 · 체크)도 같이 담긴다
  useEffect(() => { if (tasks) taskCache.set(key, { tasks, rev: revisions, trunc: truncated }); }, [key, tasks, revisions, truncated]);
  /** 몇 건만 — 받은 행은 바꿔 끼우고, 물었는데 안 온 번호(지웠거나 안 보이게 됨)는 뺀다 */
  const refreshSome = useCallback(async (ids: number[]) => {
    const t = await api<{ tasks: EdTask[] }>(`/api/tasks${qs(`ids=${ids.join(",")}`)}`);
    const got = new Map(t.tasks.map((x) => [x.id, x]));
    setTasks((xs) => {
      if (!xs) return xs;
      const asked = new Set(ids);
      const seen = new Set<number>();
      const next: EdTask[] = [];
      for (const x of xs) {
        const n = got.get(x.id);
        if (n) { next.push(n); seen.add(x.id); } else if (!asked.has(x.id)) next.push(x);
      }
      for (const [id, n] of Array.from(got)) if (!seen.has(id)) next.push(n);
      return next;
    });
  }, [qs]);
  useEffect(() => { void reload(); }, [reload]);
  useOnChanged((d) => {
    const ids = d.taskIds?.filter((n) => Number.isInteger(n) && n > 0) ?? [];
    if (ids.length && ids.length <= 50) void refreshSome(ids).catch(() => reload());
    else void reload();
  });
  return { tasks, revisions, truncated, reload, setTasks };
}

/** 업무 고치기. 서버가 돌려준 것(반복 업무의 다음 회차 등)을 그대로 돌려준다 */
export async function patchTask(id: number, body: Record<string, unknown>, quiet = false): Promise<{ ok?: boolean; next?: { id: number; dueDate: string | null } | null }> {
  const r = await api<{ ok?: boolean; next?: { id: number; dueDate: string | null } | null }>(`/api/tasks/${id}`, { method: "PATCH", body });
  if (!quiet) emitChanged({ taskIds: r.next ? [id, r.next.id] : [id] });
  return r;
}
export async function createTask(body: Record<string, unknown>): Promise<{ id: number }> {
  const d = await api<{ id?: number; task?: { id: number } }>("/api/tasks", { method: "POST", body });
  const id = d.id ?? d.task?.id ?? 0;
  emitChanged(id ? { taskIds: [id] } : undefined);
  return { id };
}
export async function deleteTask(id: number, quiet = false): Promise<void> {
  await api(`/api/tasks/${id}`, { method: "PATCH", body: { isActive: false } });
  if (!quiet) emitChanged({ taskIds: [id] });
}
/** 지운 업무 되살리기 — 지운 뒤 「되돌리기」 */
export async function restoreTask(id: number, quiet = false): Promise<void> {
  await api(`/api/tasks/${id}`, { method: "PATCH", body: { isActive: true } });
  if (!quiet) emitChanged({ taskIds: [id] });
}
/** 업무 요청 보내기(수락을 거친다) — 등록 창 · 한 줄 등록창에서 담당을 남으로 골랐을 때 「요청으로 보내기」 */
export async function sendRequest(body: { toId: number; title: string; priority?: string; dueDate?: string | null; body?: string }): Promise<void> {
  await api("/api/ed/requests", { method: "POST", body });
  emitChanged();
}

/** 마지막으로 고른 카테고리 — 이 브라우저에만 기억한다(빠른 등록이 「기타」로 쌓이지 않게) */
const LAST_AREA = "ed-last-area";
export function lastArea(): number | null {
  try { const n = Number(localStorage.getItem(LAST_AREA)); return Number.isInteger(n) && n > 0 ? n : null; } catch { return null; }
}
export function rememberArea(id: number | null | undefined) {
  try { if (id) localStorage.setItem(LAST_AREA, String(id)); } catch { /* 기억 못 해도 등록은 된다 */ }
}
