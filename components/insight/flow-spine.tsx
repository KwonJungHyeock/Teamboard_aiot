"use client";

// 흐름 줄기 — 흐름 화면(/v3/flow) 맨 위 한 곳에만. 2026-12-21 대표: 「비행 궤적」, 높이는 전의 절반쯤.
//   머리 남색 띠가 이 그림 아래까지 내려오고, 그 위로 노란 궤적 하나가 가입 → 이용권 → 수업 → 유료 로 떠오른다.
//   같은 사람들(최근 4주 가입)만 센다 — lib/insight/flow.ts. 궤적 굵기 = 그 단계 사람 수, 끝 = 종이비행기와 유료 숫자.
//   지금 보는 구간이 다루는 단계만 흰 글씨(active), 나머지는 흐리게. 단계를 누르면 그 구간으로(onNode).
//   움직임: 세션에 처음 볼 때 비행기가 궤적을 그리며 한 번 날아가고, 그 뒤엔 궤적을 따라 빛 한 줄기만 두 번.
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type RefObject } from "react";
import type { FlowKey, FlowModel } from "@/lib/insight/flow";

const W = 1200, X0 = 40, X1 = W - 110, YT = 40, H = 220, Y0 = 150, FLY = 1.8, SEEN = "fs-fly";
type Pt = { x: number; y: number };

/** 궤적 중심선 — 처음엔 낮고 평평하게, 가운데서 솟고, 끝에서 비스듬히 올라간다(시안 A 모양). 굽은 선 두 토막 */
function trail(y0: number) {
  const d = y0 - YT, X = (f: number) => X0 + f * (X1 - X0), Y = (k: number) => y0 - k * d;
  const segs: Pt[][] = [
    [{ x: X(0), y: y0 }, { x: X(.22), y: y0 }, { x: X(.34), y: Y(.3727) }, { x: X(.5), y: Y(.5455) }],
    [{ x: X(.5), y: Y(.5455) }, { x: X(.66), y: Y(.7182) }, { x: X(.8), y: Y(.8818) }, { x: X(1), y: YT }],
  ];
  const at = (s: Pt[], t: number): Pt => {
    const u = 1 - t, a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, e = t * t * t;
    return { x: a * s[0].x + b * s[1].x + c * s[2].x + e * s[3].x, y: a * s[0].y + b * s[1].y + c * s[2].y + e * s[3].y };
  };
  const pts: Pt[] = [segs[0][0]];
  segs.forEach((s) => { for (let k = 1; k <= 120; k++) pts.push(at(s, k / 120)); });
  const len = [0];
  for (let i = 1; i < pts.length; i++) len.push(len[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
  const L = len[len.length - 1];
  /** 길이 s 지점의 좌표와 기울기(라디안) */
  const point = (s: number) => {
    const v = Math.max(0, Math.min(L, s));
    let i = 1; while (i < len.length - 1 && len[i] < v) i++;
    const f = (v - len[i - 1]) / Math.max(1e-6, len[i] - len[i - 1]), a = pts[i - 1], b = pts[i];
    return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, ang: Math.atan2(b.y - a.y, b.x - a.x) };
  };
  const f1 = (n: number) => n.toFixed(1);
  const d0 = `M${f1(segs[0][0].x)} ${f1(y0)} ` + segs.map((s) => `C${s.slice(1).map((q) => `${f1(q.x)} ${f1(q.y)}`).join(" ")}`).join(" ");
  return { L, point, d: d0 };
}

// 인트로와 같은 종이비행기(코가 232,8)
export function Plane() {
  return (
    <g className="fs-pl" transform="rotate(25.5) scale(.3) translate(-232 -8)">
      <path d="M232 8L8 74L98 88Z" fill="#ffc72c" /><path d="M98 88L86 146L124 96Z" fill="#c98a05" />
      <path d="M232 8L86 146L124 96Z" fill="#f0ac10" /><path d="M232 8L124 96L196 104Q204 104 206 96Z" fill="#ffd451" />
    </g>
  );
}

export function FlowSpine({ model, active = [], onNode, hrefOf, label = "최근 4주 가입한 선생님 계정의 흐름" }: {
  model: FlowModel;
  /** 진하게 보일 단계 — 비우면 모두 진하게 */
  active?: FlowKey[];
  onNode: (k: FlowKey) => void;
  hrefOf: (k: FlowKey) => string;
  label?: string;
}) {
  const uid = `fs${useId().replace(/:/g, "")}`;
  const fig = useRef<HTMLElement>(null);
  const [still, setStill] = useState(true);
  // 세션에 처음 볼 때만 날아간다(움직임 줄이기 켠 사람은 늘 멈춘 그림)
  const [fly] = useState(() => {
    if (typeof window === "undefined") return false;
    try { return !sessionStorage.getItem(SEEN) && !window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; }
  });
  useEffect(() => {
    try { sessionStorage.setItem(SEEN, "1"); } catch { /* 저장 못 함 */ }
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const upd = () => setStill(mq.matches); upd(); mq.addEventListener("change", upd);
    return () => mq.removeEventListener("change", upd);
  }, []);
  useSky(fig);

  const G = useMemo(() => {
    const st = model.nodes;
    const max = Math.max(1, ...st.map((n) => n.value));
    const T = trail(Y0), n = st.length;
    const arc = st.map((_, i) => (n > 1 ? (i / (n - 1)) * T.L : 0));
    const wOf = (i: number) => 5 + 30 * Math.sqrt(st[i].value / max);
    const wAt = (s: number) => {
      for (let i = 0; i < n - 1; i++) if (s <= arc[i + 1]) { const f = (s - arc[i]) / Math.max(1e-6, arc[i + 1] - arc[i]); return wOf(i) + (wOf(i + 1) - wOf(i)) * f; }
      return wOf(n - 1);
    };
    // 굵기가 줄어드는 궤적 몸통
    const up: string[] = [], dn: string[] = [];
    for (let k = 0; k <= 160; k++) {
      const s = (k / 160) * T.L, q = T.point(s), w = wAt(s) / 2, sx = Math.sin(q.ang) * w, cy = Math.cos(q.ang) * w;
      up.push(`${(q.x + sx).toFixed(1)},${(q.y - cy).toFixed(1)}`); dn.unshift(`${(q.x - sx).toFixed(1)},${(q.y + cy).toFixed(1)}`);
    }
    const body = `M${up.join(" L")} L${dn.join(" L")} Z`;
    const stages = st.map((node, i) => ({ node, ...T.point(arc[i]), w: wOf(i) / 2, f: n > 1 ? i / (n - 1) : 0 }));
    const flows = model.edges;
    const rates = st.slice(0, -1).map((a, i) => {
      const e = flows.find((x) => x.from === a.key && x.to === st[i + 1].key), s = (arc[i] + arc[i + 1]) / 2, q = T.point(s);
      return { e, a: a.key, b: st[i + 1].key, x: q.x, y: q.y - wAt(s) / 2 - 10, f: s / T.L };
    });
    const end = T.point(T.L), tip = { x: end.x + Math.cos(end.ang) * 34, y: end.y + Math.sin(end.ang) * 34, deg: (end.ang * 180) / Math.PI };
    return { T, body, stages, rates, tip, ext: `${T.d} L${tip.x.toFixed(1)} ${tip.y.toFixed(1)}` };
  }, [model]);

  const on = (k: FlowKey) => !active.length || active.includes(k);
  const go = (e: MouseEvent, k: FlowKey) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    onNode(k);
  };
  const st = G.stages.map((s) => s.node);
  const say = st.map((n) => `${n.label} ${n.value.toLocaleString()}${n.unit}`).join(" → ");
  const delay = (f: number) => (fly ? { animationDelay: `${(f * FLY).toFixed(2)}s` } : undefined);
  const goal = G.stages[G.stages.length - 1];

  return (
    <figure ref={fig} className={`fs fs-sky${still ? " still" : ""}${fly ? " fly" : ""}`}
            aria-label={`${label} — ${say}`}>
      <div className="fs-scroll">
        <svg viewBox={`0 0 ${W} ${H}`} className="fs-svg" role="presentation">
          <defs>
            <linearGradient id={`${uid}-y`} x1="0" x2="1">
              <stop offset="0" stopColor="#ffc72c" stopOpacity=".18" /><stop offset=".7" stopColor="#ffc72c" stopOpacity=".5" /><stop offset="1" stopColor="#ffd451" stopOpacity=".95" />
            </linearGradient>
            <filter id={`${uid}-g`} x="-10%" y="-50%" width="120%" height="200%"><feGaussianBlur stdDeviation="10" /></filter>
            {fly && (
              <mask id={`${uid}-m`} maskUnits="userSpaceOnUse" x="-60" y="-60" width={W + 120} height={H + 120}>
                <path d={G.ext} fill="none" stroke="#fff" strokeWidth="96" pathLength={1} strokeDasharray="1 1" strokeDashoffset="1">
                  <animate attributeName="stroke-dashoffset" from="1" to="0" dur={`${FLY}s`} fill="freeze" />
                </path>
              </mask>
            )}
          </defs>

          {/* 궤적 — 번짐 · 몸통 · 가운데 빛줄 */}
          <g mask={fly ? `url(#${uid}-m)` : undefined}>
            <path d={G.body} className="fs-glow" filter={`url(#${uid}-g)`} />
            <path d={G.body} style={{ fill: `url(#${uid}-y)` }} />
            <path d={G.T.d} className="fs-core" />
          </g>
          {!still && (
            <path d={G.T.d} className="fs-glint" pathLength={1} strokeDasharray="0.05 1.05" strokeDashoffset="0.05">
              <animate attributeName="stroke-dashoffset" values="0.05;-1;-1" keyTimes="0;.4;1" dur="7s" begin={fly ? `${FLY + .4}s` : "1.2s"} repeatCount="2" fill="freeze" />
            </path>
          )}

          {/* 넘어간 사람 */}
          {G.rates.map((r) => (
            <text key={`${r.a}-${r.b}`} x={r.x} y={r.y} className={`fs-rate${on(r.a) && on(r.b) ? " on" : ""}`} style={delay(r.f)}>
              <title>{r.e?.window ?? ""}</title>{r.e && r.e.rate > 0 ? `+${r.e.rate.toLocaleString()}` : "0"}
            </text>
          ))}

          {/* 단계 — 숫자는 위, 이름은 아래, 궤적을 가로지르는 눈금 하나 */}
          {G.stages.slice(0, -1).map(({ node, x, y, w, f }) => (
            <a key={node.key} href={hrefOf(node.key)} className={`fs-st${on(node.key) ? " on" : ""}`} onClick={(e) => go(e, node.key)} style={delay(f)}>
              <title>{`${node.label} ${node.value.toLocaleString()}${node.unit} · ${node.sub}`}</title>
              <rect x={x - 56} y={y - w - 52} width={112} height={w * 2 + 104} className="fs-hit" />
              <line x1={x} x2={x} y1={y - w - 6} y2={y + w + 6} className="fs-tick" />
              <text x={x} y={y - w - 18} className="fs-v">{node.value.toLocaleString()}<tspan className="u">{node.unit}</tspan></text>
              <text x={x} y={y + w + 28} className="fs-l">{node.label}</text>
              <text x={x} y={y + w + 46} className="fs-s">{node.sub}</text>
            </a>
          ))}

          {/* 끝 — 종이비행기와 유료 숫자 */}
          {goal && (
            <a href={hrefOf(goal.node.key)} className={`fs-st goal${on(goal.node.key) ? " on" : ""}`} onClick={(e) => go(e, goal.node.key)} style={delay(1)}>
              <title>{`${goal.node.label} ${goal.node.value.toLocaleString()}${goal.node.unit} · ${goal.node.sub}`}</title>
              <rect x={goal.x - 14} y={goal.y + 14} width={110} height={108} className="fs-hit" />
              <text x={goal.x - 12} y={goal.y + 70} className="fs-gv">{goal.node.value.toLocaleString()}<tspan className="u">{goal.node.unit}</tspan></text>
              <text x={goal.x - 10} y={goal.y + 94} className="fs-gl">{goal.node.label}</text>
              <text x={goal.x - 10} y={goal.y + 112} className="fs-gs">{goal.node.sub}</text>
            </a>
          )}
          {fly ? (
            <g className="fs-plane">
              <animateMotion path={G.ext} dur={`${FLY}s`} rotate="auto" fill="freeze" />
              <Plane />
            </g>
          ) : (
            <g className="fs-plane" transform={`translate(${G.tip.x.toFixed(1)} ${G.tip.y.toFixed(1)}) rotate(${G.tip.deg.toFixed(1)})`}><Plane /></g>
          )}
        </svg>
      </div>
    </figure>
  );
}

/** 머리 남색 띠를 흐름 그림 아래까지 늘린다 — .ed-app 에 --fs-sky(px)를 적고, CSS 는 :has(.fs-sky) 일 때만 그 값을 쓴다 */
export function useSky(fig: RefObject<HTMLElement>) {
  useLayoutEffect(() => {
    const el = fig.current, app = el?.closest<HTMLElement>(".ed-app");
    if (!el || !app) return;
    // 띠는 .ed-app 에 붙어 있고 글은 .ed-page 안에서 굴러간다 — 굴릴 때마다 띠도 그림을 따라 줄여야
    // 글이 남색 밑으로 들어가지 않는다. 다만 굴러가는 칸의 윗선(머리 · 탭 아래)보다 짧아지지는 않게.
    const page = el.closest<HTMLElement>(".ed-page");
    let raf = 0;
    const put = () => {
      raf = 0;
      const r = el.getBoundingClientRect(), a = app.getBoundingClientRect();
      const floor = page ? page.getBoundingClientRect().top - a.top : 68;
      app.style.setProperty("--fs-sky", `${Math.round(Math.max(floor, r.bottom - a.top + app.scrollTop + 22))}px`);
    };
    const onScroll = () => { if (!raf) raf = requestAnimationFrame(put); };
    put();
    const ro = new ResizeObserver(put);
    ro.observe(el); if (el.parentElement) ro.observe(el.parentElement);
    window.addEventListener("resize", put);
    page?.addEventListener("scroll", onScroll, { passive: true });
    return () => { ro.disconnect(); cancelAnimationFrame(raf); window.removeEventListener("resize", put); page?.removeEventListener("scroll", onScroll); app.style.removeProperty("--fs-sky"); };
  }, [fig]);
}
