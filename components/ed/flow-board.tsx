"use client";

// 흐름판 — 요약 맨 위. 회원 퍼널을 입체 막대 그래프로: 막대 높이 = 그 단계 사람 수, 막대 사이 관 굵기 · 흐르는 점 = 최근 실제로 넘어간 사람.
//   빨간 표 = 오늘 연락할 묶음(단계에서 새어 나간 사람), 우리 팀 → 표 선 = 오늘 남긴 연락. 연락이 새로 들어오면 그 선으로 빛이 한 번 달린다.
//   움직임 줄이기를 켠 기기에서는 점 · 물결 없이 멈춘 그림. 좁은 화면은 막대를 가로로 눕혀 세로로 쌓는다.
import { useEffect, useMemo, useRef, useState } from "react";
import type { FlowEdge, FlowKey, FlowModel, FlowNode } from "@/lib/platform-flow";

const STAGES: FlowKey[] = ["web", "signup", "pass", "class", "paid"];
const DEP = 14, DEPY = 9; // 막대 옆면 깊이
const BADGE_W = 132, BADGE_H = 44;

type Bar = { k: FlowKey; cx: number; cy: number; x0: number; y0: number; w: number; h: number; horiz: boolean };
type Box = { k: FlowKey; cx: number; cy: number; w: number; h: number };

// 단계별 그림 — 24칸 선 그림(이 앱의 다른 아이콘과 같은 방식)
const ICON: Partial<Record<FlowKey, string>> = {
  web: "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M3 12h18M12 3c3.2 3.4 3.2 14.6 0 18M12 3c-3.2 3.4-3.2 14.6 0 18",
  signup: "M10 4a4 4 0 1 0 0 8a4 4 0 1 0 0-8M3 20c0-3.9 3.1-7 7-7s7 3.1 7 7M19 7v6M16 10h6",
  pass: "M3 7h18v3a2 2 0 0 0 0 4v3H3v-3a2 2 0 0 0 0-4zM15 7v10",
  class: "M3 4h18v12H3zM8 20h8M12 16v4M10 7.5v5l4.3-2.5z",
  paid: "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M7.5 8.5l2 7l2.5-6l2.5 6l2-7M7 12h10",
  team: "M9 4.5a3.5 3.5 0 1 0 0 7a3.5 3.5 0 1 0 0-7M2.5 20c0-3.6 2.9-6.5 6.5-6.5s6.5 2.9 6.5 6.5M16.5 6.5a2.5 2.5 0 1 1 0 5M17 14c2.6.4 4.5 2.8 4.5 6",
};
function Icon({ k, x, y, s = 18 }: { k: FlowKey; x: number; y: number; s?: number }) {
  const d = ICON[k]; if (!d) return null;
  return <path d={d} transform={`translate(${x - s / 2},${y - s / 2}) scale(${s / 24})`} className="fb-ico" />;
}

function layout(nodes: FlowNode[], tall: boolean) {
  const stages = STAGES.filter((k) => nodes.some((n) => n.key === k));
  const by = new Map(nodes.map((n) => [n.key, n]));
  const maxS = Math.max(1, ...stages.map((k) => by.get(k)!.value));
  const risks = nodes.filter((n) => n.kind === "risk");
  const bars = new Map<FlowKey, Bar>();
  const boxes = new Map<FlowKey, Box>();
  let W: number, H: number;
  if (!tall) {
    W = 1200; H = 436;
    const yb = 236, bw = 62, x0 = 110, x1 = 1070, step = (x1 - x0) / Math.max(1, stages.length - 1);
    stages.forEach((k, i) => {
      const h = 26 + 136 * Math.sqrt(by.get(k)!.value / maxS), cx = x0 + step * i;
      bars.set(k, { k, cx, cy: yb - h / 2, x0: cx - bw / 2, y0: yb - h, w: bw, h, horiz: false });
    });
    const px = (k: FlowKey) => bars.get(k)!.cx;
    const ry = 344;
    for (const n of risks) {
      const x = n.key === "new" ? px("signup") + 100 : n.key === "unstarted" ? px("pass") + 100 : n.key === "expiring" ? px("paid") - 92 : Math.min(W - BADGE_W / 2 - 4, px("paid") + 64);
      boxes.set(n.key, { k: n.key, cx: x, cy: ry, w: BADGE_W, h: BADGE_H });
    }
    boxes.set("team", { k: "team", cx: x0, cy: ry, w: BADGE_W, h: BADGE_H });
  } else {
    W = 380;
    const x0 = 44, bt = 30, top0 = 70, step = 140;
    stages.forEach((k, i) => {
      const L = 24 + 150 * Math.sqrt(by.get(k)!.value / maxS), cy = top0 + step * i;
      bars.set(k, { k, cx: x0 + L / 2, cy, x0, y0: cy - bt / 2, w: L, h: bt, horiz: true });
    });
    const py = (k: FlowKey) => bars.get(k)!.cy;
    for (const n of risks) {
      const y = n.key === "new" ? py("signup") + 72 : n.key === "unstarted" ? py("pass") + 72 : n.key === "expiring" ? py("paid") + 70 : py("paid") + 124;
      boxes.set(n.key, { k: n.key, cx: W - BADGE_W / 2 - 14, cy: y, w: BADGE_W, h: BADGE_H });
    }
    H = py("paid") + 236;
    boxes.set("team", { k: "team", cx: W - BADGE_W / 2 - 14, cy: H - 36, w: BADGE_W, h: BADGE_H });
  }
  return { bars, boxes, W, H };
}

function pathOf(e: FlowEdge, bars: Map<FlowKey, Bar>, boxes: Map<FlowKey, Box>, tall: boolean, W: number): string | null {
  if (e.kind === "flow") {
    const a = bars.get(e.from), b = bars.get(e.to); if (!a || !b) return null;
    if (tall) { const x = 22; return `M${x},${a.cy} C${x - 8},${a.cy + 50} ${x - 8},${b.cy - 50} ${x},${b.cy}`; }
    // 두 막대 중 낮은 쪽의 가운데 높이로 — 막대 옆면에서 나가 다음 막대 앞면으로
    const yb = a.y0 + a.h, y = yb - Math.min(a.h, b.h) * 0.45;
    const ax = a.x0 + a.w + DEP * 0.6, bx = b.x0 - 2, dx = bx - ax;
    return `M${ax},${y - DEPY * 0.4} C${ax + dx / 2},${y - 26} ${bx - dx / 2},${y - 26} ${bx},${y}`;
  }
  if (e.kind === "leak") {
    const a = bars.get(e.from), b = boxes.get(e.to); if (!a || !b) return null;
    if (tall) { const sx = a.x0 + a.w * 0.6, sy = a.y0 + a.h, ex = b.cx - b.w / 2; return `M${sx},${sy} C${sx},${b.cy} ${sx},${b.cy} ${ex},${b.cy}`; }
    const yb = a.y0 + a.h, left = b.cx < a.cx;
    const sx = left ? a.x0 + 4 : a.x0 + a.w + DEP * 0.5, sy = yb - 6 - (left ? 0 : DEPY * 0.5), ey = b.cy - b.h / 2;
    return `M${sx},${sy} C${b.cx},${sy} ${b.cx},${sy} ${b.cx},${ey}`;
  }
  const a = boxes.get("team"), b = boxes.get(e.to); if (!a || !b) return null;
  if (tall) { const sx = a.cx + a.w / 2, ex = b.cx + b.w / 2; return `M${sx},${a.cy} C${W - 2},${a.cy} ${W - 2},${b.cy} ${ex},${b.cy}`; }
  const sb = a.cy + a.h / 2, eb = b.cy + b.h / 2, ey = Math.max(sb, eb) + 38;
  return `M${a.cx + 20},${sb} C${a.cx + 20},${ey} ${b.cx},${ey} ${b.cx},${eb}`;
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

function Bar3D({ b, tone, idx }: { b: Bar; tone: string; idx: number }) {
  const { x0, y0, w, h } = b;
  const front = `M${x0},${y0} h${w} v${h} h${-w} Z`;
  const topF = `M${x0},${y0} L${x0 + w},${y0} L${x0 + w + DEP},${y0 - DEPY} L${x0 + DEP},${y0 - DEPY} Z`;
  const side = `M${x0 + w},${y0} L${x0 + w + DEP},${y0 - DEPY} L${x0 + w + DEP},${y0 + h - DEPY} L${x0 + w},${y0 + h} Z`;
  const origin = b.horiz ? `${x0}px ${b.cy}px` : `${b.cx}px ${y0 + h}px`;
  return (
    <g className={`fb-bar ${tone}${b.horiz ? " h" : ""}`} style={{ transformOrigin: origin, animationDelay: `${idx * 90}ms` }}>
      {!b.horiz && <ellipse cx={b.cx + DEP / 2} cy={y0 + h - 2} rx={w * 0.78} ry={7} className="fb-floor" />}
      <path d={side} className="fb-side" />
      <path d={front} className="fb-front" fill={`url(#fb-${tone})`} />
      <path d={topF} className="fb-top" />
      <path d={`M${x0 + 1.5},${y0 + 1} v${h - 2}`} className="fb-edge-hi" />
    </g>
  );
}

export function FlowBoard({ model, lines, note }: { model: FlowModel; lines: { text: string; tone: string }[]; note?: string }) {
  const rank = { bad: 0, mid: 1, good: 2 } as Record<string, number>;
  const head = [...lines].sort((a, b) => (rank[a.tone] ?? 3) - (rank[b.tone] ?? 3))[0];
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

  const { bars, boxes, W, H } = useMemo(() => layout(model.nodes, tall), [model.nodes, tall]);
  const maxFlow = Math.max(1, ...model.edges.filter((e) => e.kind === "flow").map((e) => e.rate));
  const edges = model.edges.flatMap((e, i) => {
    const d = pathOf(e, bars, boxes, tall, W); if (!d) return [];
    const a = bars.get(e.from) ?? boxes.get(e.from)!, b = bars.get(e.to) ?? boxes.get(e.to)!;
    const len = Math.hypot(b.cx - a.cx, b.cy - a.cy) * 1.15;
    return [{ e, d, i, len, ...dots(e, len) }];
  });
  const careD = new Map(edges.filter((x) => x.e.kind === "care").map((x) => [x.e.to, x.d]));
  const say = model.nodes.filter((n) => n.kind !== "team").map((n) => `${n.label} ${n.value}${n.unit}`).join(", ");
  const tone = (k: FlowKey) => (k === "paid" ? "green" : "blue");

  return (
    <div className={`fb${still ? " still" : ""}`} ref={wrap}>
      <div className="stage3d fb-stage">
      <svg viewBox={`0 0 ${W} ${H}`} className="fb-svg" role="img" aria-label={`회원 흐름 — ${say}. 오늘 연락 ${model.today}건`}>
        <defs>
          {["blue", "green"].map((t) => (
            <linearGradient key={t} id={`fb-${t}`} x1="0" x2={tall ? "0" : "1"} y1="0" y2={tall ? "1" : "0"} className={`fb-g ${t}`}>
              <stop offset="0%" className="s0" /><stop offset="55%" className="s1" /><stop offset="100%" className="s2" />
            </linearGradient>
          ))}
          <linearGradient id="fb-tube" gradientUnits="userSpaceOnUse" x1="0" x2={W} y1="0" y2="0">
            <stop offset="0%" className="fb-t0" /><stop offset="100%" className="fb-t1" />
          </linearGradient>
          <filter id="fb-soft" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="3" /></filter>
          <filter id="fb-glow" x="-100%" y="-100%" width="300%" height="300%">
            <feGaussianBlur stdDeviation="2.4" result="b" /><feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
          </filter>
          <filter id="fb-card" x="-20%" y="-30%" width="140%" height="180%">
            <feDropShadow dx="0" dy="6" stdDeviation="6" floodColor="#0b1220" floodOpacity=".14" />
          </filter>
        </defs>

        {/* 바닥 눈금 — 막대가 서 있는 판 */}
        {!tall && (() => { const any = bars.values().next().value; if (!any) return null; const yb = any.y0 + any.h;
          return <path d={`M40,${yb} L${W - 40},${yb}`} className="fb-ground" />; })()}

        {/* 선 — 흐르는 관: 바깥 번짐 + 안쪽 관 */}
        {edges.map(({ e, d, i }) => {
          const w = e.kind === "flow" ? 3 + 9 * Math.sqrt(e.rate / maxFlow) : 0;
          return (
            <g key={`l${i}`}>
              {e.kind === "flow" && e.rate > 0 && <path d={d} className="fb-tube-glow" style={{ strokeWidth: w + 12 }} filter="url(#fb-soft)" />}
              <path id={`fb-e${i}`} d={d} className={`fb-edge ${e.kind}${e.rate ? " on" : ""}`} style={e.kind === "flow" ? { strokeWidth: w } : undefined}>
                <title>{`${e.window} ${e.rate}`}</title>
              </path>
              {e.kind === "flow" && e.rate > 0 && <path d={d} className="fb-tube-hi" style={{ strokeWidth: Math.max(1, w * 0.28) }} />}
            </g>
          );
        })}

        {/* 막대 — 단계 사람 수 */}
        {model.nodes.filter((n) => n.kind === "stage").map((n, idx) => {
          const b = bars.get(n.key); if (!b) return null;
          const yb = b.y0 + b.h;
          return (
            <a key={n.key} href={n.href} className="fb-node stage" aria-label={`${n.label} ${n.value}${n.unit} · ${n.sub}`}>
              <Bar3D b={b} tone={tone(n.key)} idx={idx} />
              {b.horiz
                ? <>
                    {b.w >= 40 && <Icon k={n.key} x={b.x0 + 17} y={b.cy} s={17} />}
                    <text x={b.x0 + b.w + DEP + 8} y={b.cy + 4} className="fb-v st">{n.value.toLocaleString()}<tspan className="fb-u">{n.unit}</tspan></text>
                    <text x={b.x0} y={b.y0 - DEPY - 9} className="fb-l st">{n.label} <tspan className="fb-s">· {n.sub}</tspan></text>
                  </>
                : <>
                    {b.h >= 46 && <Icon k={n.key} x={b.cx} y={yb - 20} />}
                    <text x={b.cx + DEP / 2} y={b.y0 - DEPY - 12} className="fb-v">{n.value.toLocaleString()}<tspan className="fb-u">{n.unit}</tspan></text>
                    <text x={b.cx} y={yb + 26} className="fb-l">{n.label}</text>
                    <text x={b.cx} y={yb + 43} className="fb-s">{n.sub}</text>
                  </>}
            </a>
          );
        })}

        {/* 관 위 숫자 — 최근 넘어간 사람 */}
        {edges.filter((x) => x.e.kind === "flow" && x.e.rate > 0).map(({ e, i }) => {
          const a = bars.get(e.from)!, b = bars.get(e.to)!;
          const t = `+${e.rate.toLocaleString()}`;
          if (tall) { const y = (a.cy + b.cy) / 2 + 4; return <text key={`r${i}`} x={34} y={y} className="fb-rate st">{t}<tspan className="fb-u"> {e.window.split(" ")[0]}</tspan></text>; }
          const x = (a.x0 + a.w + DEP + b.x0) / 2, y = a.y0 + a.h - Math.min(a.h, b.h) * 0.45 - 36;
          return <text key={`r${i}`} x={x} y={y} className="fb-rate">{t}<tspan className="fb-u"> {e.window.split(" ")[0]}</tspan></text>;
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

        {/* 표 — 연락할 묶음 · 우리 팀 */}
        {model.nodes.filter((n) => n.kind !== "stage").map((n, idx) => {
          const b = boxes.get(n.key); if (!b) return null;
          const hot = n.kind === "risk" && n.value > 0, team = n.kind === "team";
          const hit = bursts.some((x) => x.to === n.key);
          const x = b.cx - b.w / 2, y = b.cy - b.h / 2;
          return (
            <a key={n.key} href={n.href} className={`fb-node ${n.kind}${hot ? " hot" : ""}${n.kind === "risk" && !hot ? " calm" : ""}`}
               aria-label={`${n.label} ${n.value}${n.unit} · ${n.sub}`}>
              {!still && hot && <rect x={x} y={y} width={b.w} height={b.h} rx={b.h / 2} className="fb-ripple" style={{ animationDelay: `${(idx * 0.53) % 2}s` }} />}
              {hit && <rect x={x} y={y} width={b.w} height={b.h} rx={b.h / 2} className="fb-ripple now" />}
              <g className="fb-card-g" style={{ transformOrigin: `${b.cx}px ${b.cy}px` }}>
                <rect x={x} y={y} width={b.w} height={b.h} rx={b.h / 2} className="fb-badge" filter="url(#fb-card)" />
                <circle cx={x + b.h / 2} cy={b.cy} r={b.h / 2 - 5} className="fb-chip" />
                {team ? <Icon k="team" x={x + b.h / 2} y={b.cy} s={18} />
                      : <text x={x + b.h / 2} y={b.cy + 5} className="fb-cnt">{n.value}</text>}
                <text x={x + b.h + 4} y={b.cy - 3} className="fb-bl st">{n.label}</text>
                <text x={x + b.h + 4} y={b.cy + 13} className="fb-bs st">{team ? `오늘 연락 ${n.value}${n.unit}` : n.sub}</text>
              </g>
            </a>
          );
        })}
      </svg>
      </div>
      <div className="fb-foot">
        {head && <p className="fb-say" title={lines.map((l) => l.text).join("\n")}><i className={`lw-dot ${head.tone}`} />{head.text}</p>}
        <p className="fb-key">
          <span><i className="bar" />회원</span>
          <span><i className="flow" />넘어간 회원</span>
          <span><i className="leak" />연락할 회원</span>
          <span><i className="care" />오늘 남긴 연락</span>
          {note && <span className="when">{note}</span>}
        </p>
      </div>
    </div>
  );
}
