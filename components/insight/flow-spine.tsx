"use client";

// 흐름 줄기 — 인사이트 탭(핵심 지표 · 분석 · 전체 데이터 · 고객 응대 · 비용) 맨 위에 같은 그림 하나. 2026-12-21 대표: 「비행 궤적」.
//   머리 남색 띠가 이 그림 아래까지 내려오고, 그 위로 노란 궤적 하나가 방문 → 가입 → 이용권 → 수업 → 유료 로 떠오른다.
//   궤적 굵기 = 그 단계 사람 수(점점 가늘어짐), 끝 = 종이비행기와 유료 숫자. 궤적 위 노란 숫자 = 최근 실제로 넘어간 사람.
//   아래로 떨어지는 점선 = 오늘 연락할 묶음. 지금 보는 탭 · 지표가 다루는 단계만 흰 글씨(active), 나머지는 흐리게.
//   움직임: 세션에 처음 볼 때 비행기가 궤적을 그리며 날아가고(지나간 단계 숫자가 차례로 뜸), 그 뒤엔 궤적을 따라 빛 한 줄기만 가끔.
//   숫자 기준은 lib/insight/flow.ts(compute() 와 같다, 내부 계정 뺌).
import { useRouter } from "next/navigation";
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type RefObject } from "react";
import { compute, type CalcInput, type CostData, type Settings } from "@/lib/insight/calc";
import { computePulse, type ContactStats } from "@/lib/insight/pulse";
import { flowModel, type FlowKey, type FlowModel } from "@/lib/insight/flow";
import type { PfClass, PfDay, PfInternal, PfKit, PfPass, PfUser } from "@/lib/insight/words";
import type { WebView } from "@/lib/insight/vercel-web";
import { pfGet } from "./pf-cache";

const W = 1200, X0 = 40, X1 = W - 110, YT = 52, YLK = 338, FLY = 1.8, SEEN = "fs-fly";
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

export function FlowSpine({ model, active = [], leaks = false, onNode, label = "회원 흐름" }: {
  model: FlowModel;
  /** 진하게 보일 단계 — 비우면 모두 진하게 */
  active?: FlowKey[];
  /** 오늘 연락할 묶음(떨어지는 점선)을 그릴지 */
  leaks?: boolean;
  /** 단계를 눌렀을 때 화면 안에서 처리했으면 true */
  onNode?: (k: FlowKey) => boolean;
  label?: string;
}) {
  const router = useRouter();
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

  const H = leaks ? 380 : 300, Y0 = leaks ? 272 : 214;
  const G = useMemo(() => {
    const st = model.nodes.filter((n) => n.kind === "stage");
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
    const flows = model.edges.filter((e) => e.kind === "flow");
    const rates = st.slice(0, -1).map((a, i) => {
      const e = flows.find((x) => x.from === a.key && x.to === st[i + 1].key), s = (arc[i] + arc[i + 1]) / 2, q = T.point(s);
      return { e, a: a.key, b: st[i + 1].key, x: q.x, y: q.y - wAt(s) / 2 - 10, f: s / T.L };
    });
    // 연락할 묶음 — 부모 단계 뒤 구간 가운데서 떨어진다. 같은 단계 묶음은 옆으로 벌린다
    const care = new Map(model.edges.filter((e) => e.kind === "care").map((e) => [e.to, e.rate]));
    const seen = new Map<number, number>();
    const drops = model.nodes.filter((x) => x.kind === "risk").map((node) => {
      const parent = model.edges.find((e) => e.kind === "leak" && e.to === node.key)?.from;
      let i = st.findIndex((x) => x.key === parent); if (i < 0) i = n - 1;
      const k = seen.get(i) ?? 0; seen.set(i, k + 1);
      const s0 = i < n - 1 ? (arc[i] + arc[i + 1]) / 2 - k * 60 : arc[i] - 40 - k * 70;
      const q = T.point(s0), xe = q.x + 14 - (i === n - 1 ? k * 150 : 0), y0 = q.y + wAt(s0) / 2 + 2;
      return { node, x0: q.x, y0, xe, d: `M${q.x.toFixed(1)},${y0.toFixed(1)} C${q.x.toFixed(1)},${(q.y + 80).toFixed(1)} ${xe.toFixed(1)},${YLK - 60} ${xe.toFixed(1)},${YLK - 6}`, today: care.get(node.key) ?? 0, right: xe + 150 > W };
    });
    const end = T.point(T.L), tip = { x: end.x + Math.cos(end.ang) * 34, y: end.y + Math.sin(end.ang) * 34, deg: (end.ang * 180) / Math.PI };
    return { T, body, stages, rates, drops, tip, ext: `${T.d} L${tip.x.toFixed(1)} ${tip.y.toFixed(1)}` };
  }, [model, Y0]);

  const on = (k: FlowKey) => !active.length || active.includes(k);
  const go = (e: MouseEvent, k: FlowKey, href: string) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    if (onNode?.(k)) return;
    router.push(href);
  };
  const st = G.stages.map((s) => s.node);
  const say = st.map((n) => `${n.label} ${n.value.toLocaleString()}${n.unit}`).join(" → ");
  const hot = G.drops.filter((l) => l.node.value > 0);
  const delay = (f: number) => (fly ? { animationDelay: `${(f * FLY).toFixed(2)}s` } : undefined);
  const goal = G.stages[G.stages.length - 1];

  return (
    <figure ref={fig} className={`fs fs-sky${still ? " still" : ""}${fly ? " fly" : ""}`}
            aria-label={`${label} — ${say}${leaks ? `. 연락할 회원 ${hot.map((l) => `${l.node.label} ${l.node.value}명`).join(", ") || "없음"}` : ""}`}>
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

          {/* 연락할 묶음 — 궤적에서 떨어지는 점선, 끝에 점과 숫자 */}
          {leaks && G.drops.map(({ node, d, xe, today, right }) => {
            const hit = node.value > 0, tx = right ? xe - 10 : xe + 10;
            return (
              <a key={node.key} href={node.href} className={`fs-drop${hit ? " hot" : ""}`} onClick={(e) => go(e, node.key, node.href)} style={delay(1)}>
                <title>{`${node.label} ${node.value}명 — 눌러서 연락${today ? ` · 오늘 ${today}건 연락함` : ""}`}</title>
                <path d={d} className="fs-dl" />
                {hit && <circle cx={xe} cy={YLK} r={11} className="fs-ring" />}
                <circle cx={xe} cy={YLK} r={hit ? 4 : 3} className="fs-dp" />
                <text x={tx} y={YLK + 5} className={`fs-dn${right ? " r" : ""}`}><tspan className="v">{node.value}</tspan>명 {node.label}</text>
                {today > 0 && <text x={tx} y={YLK + 25} className={`fs-today${right ? " r" : ""}`}>오늘 {today}건 연락</text>}
              </a>
            );
          })}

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
            <a key={node.key} href={node.href} className={`fs-st${on(node.key) ? " on" : ""}`} onClick={(e) => go(e, node.key, node.href)} style={delay(f)}>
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
            <a href={goal.node.href} className={`fs-st goal${on(goal.node.key) ? " on" : ""}`} onClick={(e) => go(e, goal.node.key, goal.node.href)} style={delay(1)}>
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
  return m ? <FlowSpine model={m} {...p} /> : <div className={`fs fs-sky fs-wait${p.leaks ? " lk" : ""}`} aria-hidden="true" />;
}
