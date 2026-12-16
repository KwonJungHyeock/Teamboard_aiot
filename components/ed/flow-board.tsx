"use client";

// 흐름판 — 요약 맨 위. 노드 = 단계(크기 = 사람 수), 선 위 점 = 최근 실제로 넘어간 사람 수(많을수록 촘촘 · 빠르게),
//   빨간 노드 = 오늘 연락할 묶음, 우리 팀 → 묶음 선 = 오늘 남긴 연락. 연락이 새로 들어오면 그 선으로 빛이 한 번 달린다.
//   움직임 줄이기를 켠 기기에서는 점 · 물결 없이 멈춘 그림. 좁은 화면은 세로로 눕힌다.
import { useEffect, useMemo, useRef, useState } from "react";
import type { FlowEdge, FlowKey, FlowModel, FlowNode } from "@/lib/platform-flow";
import { Orb, OrbDefs, type OrbTone } from "./orb";

type P = { x: number; y: number; r: number };
const STAGES: FlowKey[] = ["web", "signup", "pass", "class", "paid"];

function layout(nodes: FlowNode[], tall: boolean) {
  const stages = STAGES.filter((k) => nodes.some((n) => n.key === k));
  const by = new Map(nodes.map((n) => [n.key, n]));
  const maxS = Math.max(1, ...stages.map((k) => by.get(k)!.value));
  const risks = nodes.filter((n) => n.kind === "risk");
  const maxR = Math.max(1, ...risks.map((n) => n.value));
  const rS = (v: number) => 16 + 30 * Math.sqrt(v / maxS);
  const rR = (v: number) => (v ? 11 + 15 * Math.sqrt(v / maxR) : 9);
  const pos = new Map<FlowKey, P>();
  let W: number, H: number;
  if (!tall) {
    W = 1200; H = 420;
    const x0 = 110, x1 = 1070, step = (x1 - x0) / Math.max(1, stages.length - 1);
    stages.forEach((k, i) => pos.set(k, { x: x0 + step * i, y: 104, r: rS(by.get(k)!.value) }));
    const px = (k: FlowKey) => pos.get(k)!.x;
    // 묶음은 부모 단계에서 오른쪽 아래로 비껴 — 선이 숫자 · 글자를 가로지르지 않게
    const ry = 296;
    for (const n of risks) {
      const x = n.key === "new" ? px("signup") + 96 : n.key === "unstarted" ? px("pass") + 96 : n.key === "expiring" ? px("paid") - 100 : Math.min(W - 50, px("paid") + 70);
      pos.set(n.key, { x, y: ry, r: rR(n.value) });
    }
    pos.set("team", { x: x0, y: 318, r: 20 });
  } else {
    W = 380;
    const y0 = 64, step = 150;
    stages.forEach((k, i) => pos.set(k, { x: 70, y: y0 + step * i, r: Math.min(38, rS(by.get(k)!.value)) }));
    const py = (k: FlowKey) => pos.get(k)!.y;
    for (const n of risks) {
      const y = n.key === "new" ? py("signup") + 70 : n.key === "unstarted" ? py("pass") + 70 : n.key === "expiring" ? py("paid") - 30 : py("paid") + 80;
      pos.set(n.key, { x: 290, y, r: Math.min(22, rR(n.value)) });
    }
    H = py("paid") + 200;
    pos.set("team", { x: 290, y: H - 40, r: 18 });
  }
  return { pos, W, H };
}

function pathOf(a: P, b: P, kind: FlowEdge["kind"], tall: boolean, W: number) {
  if (kind === "care" && tall) return `M${a.x},${a.y} C${W - 6},${a.y} ${W - 6},${b.y} ${b.x},${b.y}`;
  // 넓은 화면: 묶음 글자 아래로 들어간다(선이 숫자 · 이름을 가로지르지 않게)
  if (kind === "care") { const ey = b.y + b.r + 50; return `M${a.x + a.r},${a.y} C${a.x + 140},${ey + 28} ${b.x - 70},${ey + 28} ${b.x},${ey}`; }
  if (kind === "leak") {
    // 부모 원의 옆구리에서 나가 아래 묶음으로 — 부모 밑 글자를 피한다
    const sx = a.x + Math.sign(b.x - a.x || 1) * a.r * 0.95, sy = a.y + a.r * 0.3;
    return tall ? `M${a.x + a.r},${a.y} C${a.x + 110},${a.y} ${b.x - 60},${b.y} ${b.x},${b.y}`
                : `M${sx},${sy} C${b.x},${sy} ${b.x},${b.y - 60} ${b.x},${b.y}`;
  }
  const dx = b.x - a.x, dy = b.y - a.y;
  if (Math.abs(dx) >= Math.abs(dy)) {
    const bend = Math.abs(dy) < 4 ? -22 : 0; // 같은 줄은 살짝 휘게 — 기계 같지 않게
    return `M${a.x},${a.y} C${a.x + dx / 2},${a.y + bend} ${b.x - dx / 2},${b.y + bend} ${b.x},${b.y}`;
  }
  return `M${a.x},${a.y} C${a.x},${a.y + dy / 2} ${b.x},${b.y - dy / 2} ${b.x},${b.y}`;
}

const lg = (n: number) => Math.log2(n + 1);
function dots(e: FlowEdge, len: number) {
  if (e.rate <= 0) return { k: 0, dur: 0 };
  const k = Math.min(7, Math.max(1, Math.ceil(lg(e.rate) * 1.6)));
  const speed = 42 + 26 * lg(e.rate); // px/초
  return { k, dur: Math.max(2.2, len / speed) };
}

function Burst({ d, kind }: { d: string; kind: string }) {
  const ref = useRef<SVGAnimateMotionElement>(null);
  useEffect(() => { try { ref.current?.beginElement(); } catch { /* 옛 브라우저 */ } }, []);
  return (
    <circle r={6} className={`fb-burst ${kind}`}>
      <animateMotion ref={ref} dur="1.3s" begin="indefinite" fill="freeze" path={d} />
    </circle>
  );
}

export function FlowBoard({ model, lines, note }: { model: FlowModel; lines: { text: string; tone: string }[]; note?: string }) {
  const wrap = useRef<HTMLDivElement>(null);
  const [tall, setTall] = useState(false);
  const [still, setStill] = useState(false);
  const [bursts, setBursts] = useState<{ id: number; to: FlowKey }[]>([]);
  useEffect(() => {
    const el = wrap.current; if (!el) return;
    const ro = new ResizeObserver(([e]) => setTall(e.contentRect.width < 620));
    ro.observe(el);
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const upd = () => setStill(mq.matches); upd(); mq.addEventListener("change", upd);
    return () => { ro.disconnect(); mq.removeEventListener("change", upd); };
  }, []);

  // 오늘 연락이 새로 늘면 — 우리 팀에서 그 묶음으로 빛이 한 번 달린다
  const prevCare = useRef<Map<FlowKey, number> | null>(null);
  useEffect(() => {
    const cur = new Map(model.edges.filter((e) => e.kind === "care").map((e) => [e.to, e.rate]));
    const before = prevCare.current; prevCare.current = cur;
    if (!before) return;
    const add: { id: number; to: FlowKey }[] = [];
    cur.forEach((n, k) => { if (n > (before.get(k) ?? 0)) add.push({ id: Date.now() + Math.random(), to: k }); });
    if (!add.length) return;
    setBursts((b) => [...b, ...add]);
    const t = setTimeout(() => setBursts((b) => b.filter((x) => !add.includes(x))), 1800);
    return () => clearTimeout(t);
  }, [model]);

  const { pos, W, H } = useMemo(() => layout(model.nodes, tall), [model.nodes, tall]);
  const maxFlow = Math.max(1, ...model.edges.filter((e) => e.kind === "flow").map((e) => e.rate));
  const edges = model.edges.filter((e) => pos.has(e.from) && pos.has(e.to)).map((e, i) => {
    const a = pos.get(e.from)!, b = pos.get(e.to)!;
    const d = pathOf(a, b, e.kind, tall, W);
    const len = Math.hypot(b.x - a.x, b.y - a.y) * 1.12;
    return { e, d, i, len, ...dots(e, len) };
  });
  const careD = new Map(edges.filter((x) => x.e.kind === "care").map((x) => [x.e.to, x.d]));
  const say = model.nodes.filter((n) => n.kind !== "team").map((n) => `${n.label} ${n.value}${n.unit}`).join(", ");

  return (
    <div className={`fb${still ? " still" : ""}`} ref={wrap}>
      <div className="stage3d fb-stage">
      <svg viewBox={`0 0 ${W} ${H}`} className="fb-svg" role="img" aria-label={`회원 흐름 — ${say}. 오늘 연락 ${model.today}건`}>
        <defs>
          <OrbDefs px="fb" />
          <radialGradient id="fb-halo" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="var(--accent)" stopOpacity=".20" /><stop offset="100%" stopColor="var(--accent)" stopOpacity="0" />
          </radialGradient>
          <linearGradient id="fb-tube" gradientUnits="userSpaceOnUse" x1="0" x2={W} y1="0" y2="0">
            <stop offset="0%" className="fb-t0" /><stop offset="100%" className="fb-t1" />
          </linearGradient>
        </defs>
        {/* 선 — 흐르는 관: 바깥 번짐 + 안쪽 관 */}
        {edges.map(({ e, d, i }) => {
          const w = e.kind === "flow" ? 2 + 6 * Math.sqrt(e.rate / maxFlow) : 0;
          return (
            <g key={`l${i}`}>
              {e.kind === "flow" && e.rate > 0 && <path d={d} className="fb-tube-glow" style={{ strokeWidth: w + 12 }} filter="url(#fb-soft)" />}
              <path id={`fb-e${i}`} d={d} className={`fb-edge ${e.kind}${e.rate ? " on" : ""}`}
                style={e.kind === "flow" ? { strokeWidth: w } : undefined}>
                <title>{`${e.window} ${e.rate}`}</title>
              </path>
              {e.kind === "flow" && e.rate > 0 && <path d={d} className="fb-tube-hi" style={{ strokeWidth: Math.max(1, w * 0.28) }} />}
            </g>
          );
        })}
        {/* 선 위로 흐르는 빛 — 머리 + 꼬리 둘(혜성). 시작 시각을 음수로 당겨 처음부터 흐르는 중 */}
        {!still && edges.map(({ e, i, k, dur }) => Array.from({ length: k }, (_, j) => {
          const b0 = -(dur * j) / k;
          return [0, 0.045, 0.09].map((lag, t) => (
            <circle key={`p${i}-${j}-${t}`} r={(e.kind === "leak" ? 2.6 : 3.3) * (1 - t * 0.28)} className={`fb-dot ${e.kind} t${t}`}
              filter={t === 0 ? "url(#fb-glow)" : undefined}>
              <animateMotion dur={`${dur.toFixed(2)}s`} begin={`${(b0 - lag * dur).toFixed(2)}s`} repeatCount="indefinite">
                <mpath href={`#fb-e${i}`} />
              </animateMotion>
            </circle>
          ));
        }))}
        {!still && bursts.map((b) => careD.has(b.to) && <Burst key={b.id} d={careD.get(b.to)!} kind="care" />)}
        {/* 노드 — 입체 구슬 */}
        {model.nodes.map((n, idx) => {
          const p = pos.get(n.key); if (!p) return null;
          const hot = n.kind === "risk" && n.value > 0;
          const hit = bursts.some((b) => b.to === n.key);
          const right = tall && n.kind === "stage";
          const tone: OrbTone = n.kind === "team" ? "ink" : n.kind === "stage" ? "blue" : hot ? "red" : "green";
          return (
            <a key={n.key} href={n.href} className={`fb-node ${n.kind}${hot ? " hot" : ""}${n.kind === "risk" && !hot ? " calm" : ""}`}
               aria-label={`${n.label} ${n.value}${n.unit} · ${n.sub}`}>
              {n.kind === "stage" && <circle cx={p.x} cy={p.y} r={p.r * 2} fill="url(#fb-halo)" className="fb-halo" />}
              {!still && (n.kind === "stage" || hot) && (
                <circle cx={p.x} cy={p.y} r={p.r} className="fb-ripple" style={{ animationDelay: `${(idx * 0.53) % 3}s` }} />
              )}
              {hit && <circle cx={p.x} cy={p.y} r={p.r} className="fb-ripple now" />}
              <g className="fb-core-g" style={{ transformOrigin: `${p.x}px ${p.y}px` }}>
                <Orb px="fb" cx={p.x} cy={p.y} r={p.r} tone={tone} />
              </g>
              {n.kind === "team"
                ? <>
                    <text x={p.x} y={p.y + 4} className="fb-in">팀</text>
                    <text x={p.x} y={p.y + p.r + 22} className="fb-v sm">{n.value}<tspan className="fb-u">{n.unit}</tspan></text>
                    <text x={p.x} y={p.y + p.r + 37} className="fb-l">{n.label} · {n.sub}</text>
                  </>
                : right
                  ? <>
                      <text x={p.x + p.r + 12} y={p.y - 2} className="fb-v st">{n.value.toLocaleString()}<tspan className="fb-u">{n.unit}</tspan></text>
                      <text x={p.x + p.r + 12} y={p.y + 16} className="fb-l st">{n.label}</text>
                      <text x={p.x + p.r + 12} y={p.y + 32} className="fb-s st">{n.sub}</text>
                    </>
                  : <>
                      <text x={p.x} y={p.y + p.r + (n.kind === "risk" ? 22 : 28)} className={`fb-v${n.kind === "risk" ? " sm" : ""}`}>{n.value.toLocaleString()}<tspan className="fb-u">{n.unit}</tspan></text>
                      <text x={p.x} y={p.y + p.r + (n.kind === "risk" ? 37 : 46)} className="fb-l">{n.label}</text>
                      {n.kind === "stage" && <text x={p.x} y={p.y + p.r + 62} className="fb-s">{n.sub}</text>}
                    </>}
            </a>
          );
        })}
      </svg>
      </div>
      <div className="fb-foot">
        <div className="lw-lines fb-lines">
          {lines.map((l) => <p key={l.text}><i className={`lw-dot ${l.tone}`} />{l.text}</p>)}
        </div>
        <p className="fb-key">
          <span><i className="flow" />점 = 최근 실제로 넘어간 사람</span>
          <span><i className="leak" />빨간 노드 = 오늘 연락할 회원</span>
          <span><i className="care" />우리 팀 선 = 오늘 남긴 연락(바로 반영)</span>
          {note && <span className="when">{note}</span>}
        </p>
      </div>
    </div>
  );
}
