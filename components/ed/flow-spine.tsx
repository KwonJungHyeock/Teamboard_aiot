"use client";

// 흐름 줄기 — 인사이트 네 탭(핵심 지표 · 분석 · 전체 데이터 · 고객 응대) 맨 위에 같은 그림 하나.
//   방문 → 가입 → 이용권 → 수업 → 유료 를 한 줄의 띠로 잇는다. 동그라미 크기 = 그 단계 사람 수,
//   띠 위 숫자 = 최근 실제로 넘어간 사람, 띠를 따라 흐르는 점 = 그 양. 아래로 갈라지는 빨간 선 = 오늘 연락할 묶음.
//   지금 보는 탭 · 지표가 다루는 단계만 진하게(active). 평평하게 — 상자 · 그림자 · 입체 없이 선과 원만.
//   숫자 기준은 lib/platform-flow.ts(compute() 와 같다, 내부 계정 뺌).
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, type MouseEvent } from "react";
import { compute, type CalcInput, type CostData, type Settings } from "@/lib/platform-calc";
import { computePulse, type ContactStats } from "@/lib/platform-pulse";
import { flowModel, type FlowKey, type FlowModel } from "@/lib/platform-flow";
import type { PfClass, PfDay, PfInternal, PfKit, PfPass, PfUser } from "@/lib/platform-words";
import type { WebView } from "@/lib/vercel-web";
import { pfGet } from "./pf-cache";

const W = 1200, CY = 96, RMIN = 9, RMAX = 38, XL = 100, XR = 1100, YL = 262;

export function FlowSpine({ model, active = [], leaks = false, onNode, label = "회원 흐름" }: {
  model: FlowModel;
  /** 진하게 보일 단계 — 비우면 모두 진하게 */
  active?: FlowKey[];
  /** 오늘 연락할 묶음(빨간 갈래)을 그릴지 */
  leaks?: boolean;
  /** 노드를 눌렀을 때 화면 안에서 처리했으면 true */
  onNode?: (k: FlowKey) => boolean;
  label?: string;
}) {
  const router = useRouter();
  const [still, setStill] = useState(true);
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const upd = () => setStill(mq.matches); upd(); mq.addEventListener("change", upd);
    return () => mq.removeEventListener("change", upd);
  }, []);

  const L = useMemo(() => {
    const st = model.nodes.filter((n) => n.kind === "stage");
    const max = Math.max(1, ...st.map((n) => n.value));
    const gap = st.length > 1 ? (XR - XL) / (st.length - 1) : 0;
    const pos = new Map(st.map((n, i) => [n.key, { x: XL + gap * i, r: RMIN + (RMAX - RMIN) * Math.sqrt(n.value / max) }]));
    const flows = model.edges.filter((e) => e.kind === "flow" && pos.has(e.from) && pos.has(e.to));
    const maxRate = Math.max(1, ...flows.map((e) => e.rate));
    const risks = model.nodes.filter((n) => n.kind === "risk");
    const first = pos.get(st[0]?.key === "web" ? st[1]?.key : st[0]?.key)?.x ?? XL;
    const slot = (i: number) => first + ((XR - first) / Math.max(1, risks.length - 1)) * i;
    const care = new Map(model.edges.filter((e) => e.kind === "care").map((e) => [e.to, e.rate]));
    const leak = risks.map((n, i) => {
      const parent = model.edges.find((e) => e.kind === "leak" && e.to === n.key)?.from;
      const p = parent ? pos.get(parent) : undefined;
      return { n, x: slot(i), p, today: care.get(n.key) ?? 0 };
    });
    return { st, pos, flows, maxRate, leak };
  }, [model]);

  const on = (k: FlowKey) => !active.length || active.includes(k);
  const go = (e: MouseEvent, k: FlowKey, href: string) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    if (onNode?.(k)) return;
    router.push(href);
  };
  const H = leaks ? 326 : 186;
  const say = L.st.map((n) => `${n.label} ${n.value.toLocaleString()}${n.unit}`).join(" → ");
  const hot = L.leak.filter((l) => l.n.value > 0);

  return (
    <figure className={`fs${still ? " still" : ""}`} aria-label={`${label} — ${say}${leaks ? `. 연락할 회원 ${hot.map((l) => `${l.n.label} ${l.n.value}명`).join(", ") || "없음"}` : ""}`}>
      <div className="fs-scroll">
        <svg viewBox={`0 0 ${W} ${H}`} className="fs-svg" role="presentation">
          {/* 단계 사이 띠 — 두께는 양쪽 동그라미 크기를 잇는다 */}
          {L.flows.map((e) => {
            const a = L.pos.get(e.from)!, b = L.pos.get(e.to)!;
            const ha = a.r * 0.62, hb = b.r * 0.62, mx = (a.x + b.x) / 2;
            const d = `M${a.x},${CY - ha} C${mx},${CY - ha} ${mx},${CY - hb} ${b.x},${CY - hb} L${b.x},${CY + hb} C${mx},${CY + hb} ${mx},${CY + ha} ${a.x},${CY + ha} Z`;
            const mid = `M${a.x + a.r},${CY} L${b.x - b.r},${CY}`;
            const k = e.rate > 0 ? Math.max(1, Math.round((e.rate / L.maxRate) * 7)) : 0;
            const dur = 3.6;
            return (
              <g key={`${e.from}-${e.to}`} className={`fs-band${on(e.from) && on(e.to) ? " on" : ""}`}>
                <path d={d} className="fs-rib" />
                {!still && Array.from({ length: k }, (_, j) => (
                  <circle key={j} r={2.6} className="fs-dot">
                    <animateMotion dur={`${dur}s`} begin={`${-(dur / k) * j}s`} repeatCount="indefinite" path={mid} />
                  </circle>
                ))}
                <text x={mx} y={CY - Math.max(ha, hb) - 9} className="fs-rate"><title>{e.window}</title>{e.rate > 0 ? `+${e.rate.toLocaleString()}` : "0"}</text>
              </g>
            );
          })}

          {/* 연락할 묶음 — 부모 단계에서 아래로 갈라지는 선 */}
          {leaks && L.leak.map(({ n, x, p, today }) => {
            // 단계 이름 · 설명 아래에서 갈라져 나온다(글자를 가로지르지 않게)
            const y0 = CY + RMAX + 54, x0 = p?.x ?? x;
            const d = x0 === x ? `M${x0},${y0} L${x},${YL - 9}` : `M${x0},${y0} C${x0},${y0 + 40} ${x},${YL - 50} ${x},${YL - 9}`;
            const hit = n.value > 0;
            return (
              <a key={n.key} href={n.href} className={`fs-leak${hit ? " hot" : ""}`} onClick={(e) => go(e, n.key, n.href)}>
                <title>{`${n.label} ${n.value}명 — 눌러서 연락${today ? ` · 오늘 ${today}건 연락함` : ""}`}</title>
                <path d={d} className="fs-lk" />
                {hit && !still && <circle r={2.2} className="fs-ldot"><animateMotion dur="2.4s" repeatCount="indefinite" path={d} /></circle>}
                {hit && <circle cx={x} cy={YL} r={11} className="fs-ring" />}
                <circle cx={x} cy={YL} r={5.5} className="fs-pin" />
                <text x={x} y={YL + 28} className="fs-ln"><tspan className="v">{n.value}</tspan><tspan className="u">명 </tspan>{n.label}</text>
                {today > 0 && <text x={x} y={YL + 47} className="fs-today">오늘 {today}건 연락</text>}
              </a>
            );
          })}

          {/* 단계 동그라미 — 숫자는 위, 이름은 아래 */}
          {L.st.map((n) => {
            const p = L.pos.get(n.key)!;
            return (
              <a key={n.key} href={n.href} className={`fs-node${on(n.key) ? " on" : ""}${n.key === "paid" ? " paid" : ""}`} onClick={(e) => go(e, n.key, n.href)}>
                <title>{`${n.label} ${n.value.toLocaleString()}${n.unit} · ${n.sub}`}</title>
                <circle cx={p.x} cy={CY} r={RMAX + 6} className="fs-hit" />
                <circle cx={p.x} cy={CY} r={p.r} className="fs-c" />
                <text x={p.x} y={CY - RMAX - 14} className="fs-v">{n.value.toLocaleString()}<tspan className="u">{n.unit}</tspan></text>
                <text x={p.x} y={CY + RMAX + 26} className="fs-l">{n.label}</text>
                <text x={p.x} y={CY + RMAX + 44} className="fs-s">{n.sub}</text>
              </a>
            );
          })}
        </svg>
      </div>
    </figure>
  );
}

// 스스로 숫자를 불러 그리는 판 — 분석 · 전체 데이터 · 상담 기록처럼 연락 계산이 없는 화면용
interface Raw {
  latest: { takenAt: string; extra: { quality?: { openSessions: number; longSessions: number; medianMinutes: number | null } } } | null;
  users: PfUser[]; passes: PfPass[]; classes: PfClass[]; kits: PfKit[]; daily: PfDay[]; dailyCustomer?: PfDay[];
  prevScore: { c: Record<number, number>; u: Record<number, number> }; internal: PfInternal;
}
interface Ins { settings: Settings; cost: { configured: boolean } & CostData }

export function useFlowModel(): FlowModel | null {
  const [m, setM] = useState<FlowModel | null>(null);
  useEffect(() => {
    let live = true;
    Promise.all([
      pfGet<Raw>("/api/ed/platform"), pfGet<Ins>("/api/ed/platform/insights"),
      pfGet<ContactStats>("/api/ed/platform/contact").catch(() => null),
      pfGet<WebView>("/api/ed/platform/web").catch(() => null),
    ]).then(([raw, ins, cs, w]) => {
      if (!live || !raw.latest) return;
      const x: CalcInput = {
        now: Date.parse(raw.latest.takenAt), users: raw.users, passes: raw.passes, classes: raw.classes, kits: raw.kits, daily: raw.dailyCustomer ?? raw.daily,
        internal: raw.internal, prevUserScore: raw.prevScore?.u ?? {}, quality: raw.latest.extra?.quality,
        cost: ins.cost.configured ? ins.cost : null, web: [], settings: ins.settings,
      };
      const C = compute(x), P = computePulse(x, C, cs);
      const f = w?.configured ? w.projects.find((p) => p.name === "eduino-aiot-frontend") : undefined;
      setM(flowModel(x, P.acts, cs, f?.v7 ? f.v7.visitors : null));
    }).catch(() => { /* 볼 권한이 없거나 숫자가 없으면 그리지 않는다 */ });
    return () => { live = false; };
  }, []);
  return m;
}

export function FlowSpineLive(p: Omit<Parameters<typeof FlowSpine>[0], "model">) {
  const m = useFlowModel();
  return m ? <FlowSpine model={m} {...p} /> : <div className="fs fs-wait" aria-hidden="true" />;
}
