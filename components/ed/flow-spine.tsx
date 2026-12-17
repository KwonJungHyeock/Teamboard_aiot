"use client";

// 흐름 줄기 — 인사이트 네 탭(핵심 지표 · 분석 · 전체 데이터 · 고객 응대) 맨 위에 같은 그림 하나.
//   방문 → 가입 → 이용권 → 수업 → 유료 를 한 줄의 띠로 잇는다. 동그라미 크기 = 그 단계 사람 수,
//   띠 위 숫자 = 최근 실제로 넘어간 사람, 띠를 따라 흐르는 점 = 그 양. 아래로 갈라지는 빨간 선 = 오늘 연락할 묶음.
//   지금 보는 탭 · 지표가 다루는 단계만 진하게(active). 구슬 질감 · 바닥 그림자 · 빛 반사로 깊이를 주되, 상자 · 색 띠는 쓰지 않는다.
//   숫자 기준은 lib/platform-flow.ts(compute() 와 같다, 내부 계정 뺌).
import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useState, type MouseEvent } from "react";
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
  const uid = `fs${useId().replace(/:/g, "")}`;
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
          <defs>
            {/* 구슬 질감: 왼쪽 위가 밝고 오른쪽 아래가 짙은 빛 */}
            {(["on", "off", "paid", "paidoff", "red"] as const).map((t) => (
              <radialGradient key={t} id={`${uid}-${t}`} cx="34%" cy="28%" r="78%" className={`fs-gr ${t}`}>
                <stop offset="0" className="g0" /><stop offset=".55" className="g1" /><stop offset="1" className="g2" />
              </radialGradient>
            ))}
            {/* 띠: 앞 단계에서 뒤 단계로 옅어지는 빛 */}
            {L.flows.map((e, i) => {
              const a = L.pos.get(e.from)!, b = L.pos.get(e.to)!;
              return (
                <linearGradient key={i} id={`${uid}-r${i}`} gradientUnits="userSpaceOnUse" x1={a.x} x2={b.x} y1="0" y2="0" className="fs-gb">
                  <stop offset="0" className="r0" /><stop offset="1" className="r1" />
                </linearGradient>
              );
            })}
            <linearGradient id={`${uid}-lk`} gradientUnits="userSpaceOnUse" x1="0" x2="0" y1={CY + RMAX + 58} y2={YL}><stop offset="0" className="l0" /><stop offset="1" className="l1" /></linearGradient>
          </defs>

          {/* 단계 사이 띠 — 두께는 양쪽 구슬 크기를 잇고, 위 가장자리에 빛 한 줄 */}
          {L.flows.map((e, i) => {
            const a = L.pos.get(e.from)!, b = L.pos.get(e.to)!;
            const ha = a.r * 0.62, hb = b.r * 0.62, mx = (a.x + b.x) / 2;
            const d = `M${a.x},${CY - ha} C${mx},${CY - ha} ${mx},${CY - hb} ${b.x},${CY - hb} L${b.x},${CY + hb} C${mx},${CY + hb} ${mx},${CY + ha} ${a.x},${CY + ha} Z`;
            const top = `M${a.x},${CY - ha + 1.5} C${mx},${CY - ha + 1.5} ${mx},${CY - hb + 1.5} ${b.x},${CY - hb + 1.5}`;
            const mid = `M${a.x + a.r},${CY} L${b.x - b.r},${CY}`;
            const k = e.rate > 0 ? Math.max(1, Math.round((e.rate / L.maxRate) * 7)) : 0;
            const dur = 3.6;
            return (
              <g key={`${e.from}-${e.to}`} className={`fs-band${on(e.from) && on(e.to) ? " on" : ""}`}>
                <path d={d} className="fs-rib" style={{ fill: `url(#${uid}-r${i})` }} />
                <path d={top} className="fs-rib-hi" />
                {!still && Array.from({ length: k }, (_, j) => (
                  <circle key={j} r={3} className="fs-dot">
                    <animateMotion dur={`${dur}s`} begin={`${-(dur / k) * j}s`} repeatCount="indefinite" path={mid} />
                  </circle>
                ))}
                <text x={mx} y={CY - Math.max(ha, hb) - 10} className="fs-rate"><title>{e.window}</title>{e.rate > 0 ? `+${e.rate.toLocaleString()}` : "0"}</text>
              </g>
            );
          })}

          {/* 연락할 묶음 — 단계 아래에서 갈라져 내려오는 선, 끝에 빨간 구슬 */}
          {leaks && L.leak.map(({ n, x, p, today }) => {
            // 단계 이름 · 설명 아래에서 갈라져 나온다(글자를 가로지르지 않게)
            const y0 = CY + RMAX + 58, x0 = p?.x ?? x;
            const d = x0 === x ? `M${x0},${y0} L${x},${YL - 10}` : `M${x0},${y0} C${x0},${y0 + 40} ${x},${YL - 50} ${x},${YL - 10}`;
            const hit = n.value > 0;
            return (
              <a key={n.key} href={n.href} className={`fs-leak${hit ? " hot" : ""}`} onClick={(e) => go(e, n.key, n.href)}>
                <title>{`${n.label} ${n.value}명 — 눌러서 연락${today ? ` · 오늘 ${today}건 연락함` : ""}`}</title>
                <path d={d} className="fs-lk" style={hit ? { stroke: `url(#${uid}-lk)` } : undefined} />
                {hit && !still && <circle r={2.4} className="fs-ldot"><animateMotion dur="2.4s" repeatCount="indefinite" path={d} /></circle>}
                {hit && <circle cx={x} cy={YL} r={13} className="fs-ring" />}
                <ellipse cx={x} cy={YL + 10} rx={6} ry={2} className="fs-floor" />
                <circle cx={x} cy={YL} r={hit ? 7.5 : 5.5} className="fs-pin" style={hit ? { fill: `url(#${uid}-red)` } : undefined} />
                <text x={x} y={YL + 30} className="fs-ln"><tspan className="v">{n.value}</tspan><tspan className="u">명 </tspan>{n.label}</text>
                {today > 0 && <text x={x} y={YL + 49} className="fs-today">오늘 {today}건 연락</text>}
              </a>
            );
          })}

          {/* 단계 구슬 — 숫자는 위, 이름은 아래. 바닥 그림자 · 빛 반사로 깊이 */}
          {L.st.map((n, i) => {
            const p = L.pos.get(n.key)!, act = on(n.key), paid = n.key === "paid";
            const g = `${uid}-${paid ? (act ? "paid" : "paidoff") : act ? "on" : "off"}`;
            return (
              <a key={n.key} href={n.href} className={`fs-node${act ? " on" : ""}${paid ? " paid" : ""}`} onClick={(e) => go(e, n.key, n.href)} style={{ animationDelay: `${i * 70}ms` }}>
                <title>{`${n.label} ${n.value.toLocaleString()}${n.unit} · ${n.sub}`}</title>
                <circle cx={p.x} cy={CY} r={RMAX + 6} className="fs-hit" />
                <ellipse cx={p.x} cy={CY + p.r + 5} rx={p.r * 0.7} ry={Math.max(2, p.r * 0.1)} className="fs-floor" />
                {act && <circle cx={p.x} cy={CY} r={p.r + 6} className="fs-halo" />}
                <circle cx={p.x} cy={CY} r={p.r} className="fs-c" style={{ fill: `url(#${g})` }} />
                <ellipse cx={p.x - p.r * 0.3} cy={CY - p.r * 0.42} rx={p.r * 0.42} ry={p.r * 0.22} className="fs-spec" />
                <text x={p.x} y={CY - RMAX - 14} className="fs-v">{n.value.toLocaleString()}<tspan className="u">{n.unit}</tspan></text>
                <text x={p.x} y={CY + RMAX + 31} className="fs-l">{n.label}</text>
                <text x={p.x} y={CY + RMAX + 49} className="fs-s">{n.sub}</text>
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
