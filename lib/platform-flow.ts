// 인사이트 네 탭 맨 위 「흐름 줄기」(components/ed/flow-spine.tsx) — 회원이 어디서 어디로 움직이는지 노드와 선으로.
//   노드 크기 = 그 단계 사람 수 · 선 위 입자 = 최근 실제로 넘어간 사람 수 · 빨간 갈래 = 오늘 연락할 묶음
//   우리 팀 노드 → 빨간 노드: 오늘 남긴 연락 기록(바로 반영). 숫자 기준은 compute() 와 같다(내부 계정 뺌).
import type { CalcInput } from "./platform-calc";
import { isSale } from "./platform-calc";
import { isInternal, isPaid, passLive, passState } from "./platform-words";
import type { Act, ActKind, ContactStats } from "./platform-pulse";

const DAY = 86_400_000;

export type FlowKey = "web" | "signup" | "pass" | "class" | "paid" | ActKind | "team";
export interface FlowNode { key: FlowKey; label: string; value: number; unit: string; sub: string; kind: "stage" | "risk" | "team"; href: string }
/** rate — 이 선으로 최근 넘어간 사람(또는 건) 수, window — 그 기간 설명 */
export interface FlowEdge { from: FlowKey; to: FlowKey; rate: number; window: string; kind: "flow" | "leak" | "care" }
export interface FlowModel { nodes: FlowNode[]; edges: FlowEdge[]; today: number }

// 예산 시즌(budget)은 철 묶음이라 흐름 줄기에는 안 그린다 — 연락할 회원 목록에만
const RISK_LABEL: Record<ActKind, string> = { new: "새로 가입", unstarted: "시작 안 함", expiring: "만료 임박", budget: "예산 시즌", idle_paid: "유료 미접속" };
const RISK_PARENT: Record<ActKind, FlowKey> = { new: "signup", unstarted: "pass", expiring: "paid", budget: "paid", idle_paid: "paid" };

export function flowModel(x: CalcInput, acts: Act[], cs: ContactStats | null, web7: number | null): FlowModel {
  const now = x.now;
  const people = x.users.filter((u) => !u.deletedAt && !isInternal(u, x.internal));
  const ids = new Set(people.map((u) => u.id));
  const passes = x.passes.filter((p) => ids.has(p.userId));
  const within = (iso: string | null | undefined, days: number) => !!iso && now - Date.parse(iso) <= days * DAY && Date.parse(iso) <= now + DAY;

  const holders = new Set(passes.map((p) => p.userId));
  const classed = people.filter((u) => u.sAll > 0);
  const paidUsers = new Set(passes.filter((p) => passLive(passState(p, now)) && (isPaid(p) || isSale(p, x.settings))).map((p) => p.userId));
  const signups7 = people.filter((u) => within(u.createdAt, 7)).length;
  const granted7 = new Set(passes.filter((p) => within(p.grantedAt, 7)).map((p) => p.userId)).size;
  const class7 = people.filter((u) => u.s7 > 0).length;
  const paid30 = passes.filter((p) => (isPaid(p) || isSale(p, x.settings)) && within(p.grantedAt, 30)).length;

  const nodes: FlowNode[] = [];
  const edges: FlowEdge[] = [];
  if (web7 !== null) {
    nodes.push({ key: "web", label: "웹 방문", value: web7, unit: "명", sub: "최근 7일", kind: "stage", href: "/v3/platform?tab=web" });
    edges.push({ from: "web", to: "signup", rate: signups7, window: "7일 가입", kind: "flow" });
  }
  nodes.push(
    { key: "signup", label: "가입", value: people.length, unit: "명", sub: `7일 +${signups7}`, kind: "stage", href: "/v3/platform?tab=people" },
    { key: "pass", label: "이용권 받음", value: people.filter((u) => holders.has(u.id)).length, unit: "명", sub: `7일 +${granted7}`, kind: "stage", href: "/v3/platform?tab=passes" },
    { key: "class", label: "수업 열어 봄", value: classed.length, unit: "명", sub: `7일 수업 ${class7}명`, kind: "stage", href: "/v3/platform?tab=classes" },
    { key: "paid", label: "유료 이용", value: paidUsers.size, unit: "명", sub: `30일 판매 ${paid30}건`, kind: "stage", href: "/v3/insights" },
  );
  edges.push(
    { from: "signup", to: "pass", rate: granted7, window: "7일 이용권 받음", kind: "flow" },
    { from: "pass", to: "class", rate: class7, window: "7일 수업한 회원", kind: "flow" },
    { from: "class", to: "paid", rate: paid30, window: "30일 유료 판매", kind: "flow" },
  );

  // 오늘 연락한 건수(종류별) — 우리 팀 → 묶음 선 위로 흐른다
  const today = new Date(now + 9 * 3_600_000).toISOString().slice(0, 10);
  const todayBy = new Map<string, number>();
  for (const l of cs?.last ?? []) if (new Date(Date.parse(l.at) + 9 * 3_600_000).toISOString().slice(0, 10) === today) todayBy.set(l.kind, (todayBy.get(l.kind) ?? 0) + 1);
  const todayAll = cs?.days.find((d) => d.d === today)?.n ?? 0;

  for (const k of ["new", "unstarted", "expiring", "idle_paid"] as ActKind[]) {
    const n = acts.filter((a) => a.kind === k).length;
    nodes.push({ key: k, label: RISK_LABEL[k], value: n, unit: "명", sub: n ? "연락 필요" : "없음", kind: "risk", href: `/v3/consult#act-${k}` });
    edges.push({ from: RISK_PARENT[k], to: k, rate: n, window: "연락할 회원", kind: "leak" });
    edges.push({ from: "team", to: k, rate: todayBy.get(k) ?? 0, window: "오늘 연락", kind: "care" });
  }
  nodes.push({ key: "team", label: "우리 팀", value: todayAll, unit: "건", sub: "오늘 연락", kind: "team", href: "/v3/consult#acts" });
  return { nodes, edges, today: todayAll };
}
