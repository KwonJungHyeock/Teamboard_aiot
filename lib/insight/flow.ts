// 흐름 화면(/v3/flow) 맨 위 「흐름 줄기」(components/insight/flow-spine.tsx) — 같은 사람들이 어디까지 왔나.
//   2026-12-21: 기간을 하나로 맞춘다. 「최근 4주에 가입한 선생님 계정」만 놓고 → 이용권 받음 → 수업 열어 봄 → 유료.
//   범위는 아래 「가입 → 꾸준한 수업」(run.ts)과 같은 선생님 · 강사 · 기관 계정(opensClass) — 학생 · 학부모 가입은 수업을 열지 않는다.
//   (전에는 방문 7일 · 가입 누적 · 수업 7일 · 유료 30일이 한 줄에 섞여, 퍼널처럼 보여도 같은 사람의 흐름이 아니었다.)
//   방문은 사람 단위가 아니라서 이 줄에 넣지 않는다 — 「유입」 구간에서 따로 본다. 내부 계정 · 탈퇴 회원은 뺀다.
import type { CalcInput } from "./calc";
import { isSale } from "./calc";
import { isInternal, isPaid } from "./words";
import { opensClass } from "./run";

const DAY = 86_400_000;
export const COHORT_DAYS = 28;

export type FlowKey = "signup" | "pass" | "class" | "paid";
export interface FlowNode { key: FlowKey; label: string; value: number; unit: string; sub: string }
/** rate — 앞 단계에서 이 단계로 넘어온 사람 수, window — 설명 */
export interface FlowEdge { from: FlowKey; to: FlowKey; rate: number; window: string }
export interface FlowModel { nodes: FlowNode[]; edges: FlowEdge[] }

export function flowModel(x: CalcInput): FlowModel {
  const now = x.now;
  const fresh = x.users.filter((u) => !u.deletedAt && !isInternal(u, x.internal) && opensClass(u) && now - Date.parse(u.createdAt) <= COHORT_DAYS * DAY);
  const ids = new Set(fresh.map((u) => u.id));
  const passes = x.passes.filter((p) => ids.has(p.userId));
  const holders = new Set(passes.map((p) => p.userId));
  const classed = fresh.filter((u) => holders.has(u.id) && u.sAll > 0);
  const paid = new Set(passes.filter((p) => isPaid(p) || isSale(p, x.settings)).map((p) => p.userId));
  const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "없음");

  const v = { signup: fresh.length, pass: holders.size, class: classed.length, paid: paid.size };
  const nodes: FlowNode[] = [
    { key: "signup", label: "가입", value: v.signup, unit: "명", sub: `최근 ${COHORT_DAYS / 7}주 · 선생님` },
    { key: "pass", label: "이용권 받음", value: v.pass, unit: "명", sub: pct(v.pass, v.signup) },
    { key: "class", label: "수업 열어 봄", value: v.class, unit: "명", sub: pct(v.class, v.pass) },
    { key: "paid", label: "유료", value: v.paid, unit: "명", sub: `가입의 ${pct(v.paid, v.signup)}` },
  ];
  const edges: FlowEdge[] = [
    { from: "signup", to: "pass", rate: v.pass, window: "그중 이용권을 받은 사람" },
    { from: "pass", to: "class", rate: v.class, window: "그중 수업을 한 번이라도 연 사람" },
    { from: "class", to: "paid", rate: v.paid, window: "가입한 사람 중 유료 이용권이 있는 사람(수업 여부와 상관없이)" },
  ];
  return { nodes, edges };
}
