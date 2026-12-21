"use client";

// 차트 조각 — 플랫폼 데이터 · 비용/매출 · 회원 단가 화면이 같이 쓴다(디자인 결 하나로).
//   색: 계열은 정해진 순서(--s1 파랑 → --s2 주황 → --s3 청록), 상태(좋음/주의/나쁨)는 상태색 + 글자 라벨
//   축은 하나(두 축 차트 없음) · 선 2px · 막대 끝 4px 둥글게 · 마우스를 올리면 값(툴팁)
//   글자는 글자색, 계열색은 표시(점 · 막대)에만
import { useEffect, useId, useMemo, useRef, useState } from "react";

export type Tone = "good" | "mid" | "bad" | "none";
export const TONE_LABEL: Record<Tone, string> = { good: "좋음", mid: "주의", bad: "나쁨", none: "—" };

// ── 숫자 바뀜 (2026-12-21 대표: 모션 B) ──────────────────────────────
// 0에서 세어 올리지 않는다. 숫자는 가만히 두고, 바뀌었으면 옆에 「▲ 6%p」 꼬리표가 한 번 떠서 남는다.
//   k 를 준 숫자만 「지난번 이 화면에서 본 값」(브라우저에 저장)과 견준다. k 가 없으면 꼬리표 없이 숫자만
//   (가격 시뮬레이터처럼 손으로 바꾸는 숫자에 「지난번 본 값」 꼬리표가 붙지 않게).
//   움직임 줄이기 설정이면 꼬리표가 뜨는 움직임만 없다. 화면 읽기 프로그램에는 값과 꼬리표 제목이 읽힌다.
const NUM_RE = /-?\d[\d,]*(\.\d+)?/;
const numOf = (x: string) => { const m = x.match(NUM_RE); return m ? Number(m[0].replace(/,/g, "")) : null; };
export function numDelta(from: string, to: string): { up: boolean; text: string } | null {
  const a = numOf(from), b = numOf(to);
  if (a === null || b === null || a === b) return null;
  const dec = (to.match(NUM_RE)?.[1]?.length ?? 1) - 1, d = Math.abs(b - a);
  const unit = to.includes("%") ? "%p" : to.includes("원") ? "원" : to.includes("명") ? "명" : "";
  return { up: b > a, text: `${d.toLocaleString("en-US", { minimumFractionDigits: dec, maximumFractionDigits: dec })}${unit}` };
}
export function Num({ v, k }: { v: string; k?: string }) {
  const last = useRef<string | null>(null);
  const [old, setOld] = useState<string | null>(null);
  useEffect(() => {
    if (!k) return;
    let from = last.current;
    if (from === null) { try { from = localStorage.getItem(`num:${k}`); } catch { /* 저장소를 못 쓰면 그대로 */ } }
    last.current = v;
    try { localStorage.setItem(`num:${k}`, v); } catch { /* 무시 */ }
    if (from !== null && from !== v) setOld(from);
  }, [v, k]);
  const dl = old ? numDelta(old, v) : null;
  return (
    <span className="cx-num">
      <span className="cx-n">{v}</span>
      {dl && <em className={`cx-dl ${dl.up ? "up" : "dn"}`} title={`지난번 본 값 ${old}`}>{dl.up ? "▲" : "▼"} {dl.text}</em>}
    </span>
  );
}

// ── 반원 게이지 ────────────────────────────────────────────────────
// 눈금 41개가 왼쪽부터 차례로 켜지고, 끝점(빛나는 점)이 호를 따라 돈다. 목표 눈금은 길고 진하게.
export function Gauge({ label, value, display, sub, tone, marks }: {
  label: string; value: number | null; display: string; sub: string; tone: Tone;
  /** 0~1 위치에 눈금(목표 등) */
  marks?: { at: number; label: string }[];
}) {
  // 평평한 미터(2026-12-17 인사이트 결 통일) — 큰 숫자 · 가는 줄 하나 · 목표 눈금. 반원 · 입체 없이.
  const v = value === null ? 0 : Math.max(0, Math.min(1, value));
  const [on, setOn] = useState(false);
  // 지난번 이 화면에서 본 막대 자리 — 처음 그릴 때 한 번만 읽는다(값이 나중에 조금 바뀌어도 기준은 그대로)
  const [was] = useState<number | null>(() => {
    try { const x = typeof window === "undefined" ? null : localStorage.getItem(`gv:${label}`); return x === null ? null : Number(x); } catch { return null; }
  });
  const wasShown = was !== null && value !== null && Math.abs(was - v) > 0.002 ? was : null;
  useEffect(() => {
    if (value !== null) try { localStorage.setItem(`gv:${label}`, String(v)); } catch { /* */ }
  }, [label, value, v]);
  useEffect(() => { const r = requestAnimationFrame(() => requestAnimationFrame(() => setOn(true))); return () => cancelAnimationFrame(r); }, []);
  return (
    <figure className={`cx-gauge ${tone}${on ? " on" : ""}`} aria-label={`${label} ${value === null ? "값 없음" : display} · ${TONE_LABEL[tone]}`}>
      <figcaption><span>{label}</span>{value !== null && tone !== "none" && <em className={`cx-chip ${tone}`}>{TONE_LABEL[tone]}</em>}</figcaption>
      <b><Num v={display} k={`g:${label}`} /></b>
      <span className="cx-meter" aria-hidden="true">
        {value !== null && <i style={{ width: `${(on ? v : wasShown ?? 0) * 100}%` }} />}
        {wasShown !== null && <s className="cx-was" style={{ left: `${wasShown * 100}%` }} title="지난번 본 자리" />}
        {marks?.map((m) => <s key={m.label} style={{ left: `${Math.max(0, Math.min(1, m.at)) * 100}%` }} title={m.label} />)}
      </span>
      <small>{sub}</small>
    </figure>
  );
}

// ── 작은 추이선 (숫자 위젯 아래) ─────────────────────────────────────
export function Spark({ values, color = 1 }: { values: number[]; color?: 1 | 2 | 3 | 4 }) {
  const id = useId().replace(/:/g, "");
  if (values.length < 2) return null;
  const max = Math.max(1e-9, ...values), W = 120, H = 32;
  const pts = values.map((x, i) => `${((i / (values.length - 1)) * W).toFixed(1)},${(H - 3 - (x / max) * (H - 6)).toFixed(1)}`);
  return (
    <svg className="cx-spark" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
      <defs><linearGradient id={`${id}s`} x1="0" x2="0" y1="0" y2="1"><stop offset="0" className={`cx-s${color}`} stopOpacity=".25" /><stop offset="1" className={`cx-s${color}`} stopOpacity="0" /></linearGradient></defs>
      <path d={`M0,${H} L${pts.join(" L")} L${W},${H} Z`} fill={`url(#${id}s)`} />
      <polyline points={pts.join(" ")} className={`cx-line cx-k${color}`} />
    </svg>
  );
}
/** 값 → 상태. good 기준이 bad 보다 크면 「높을수록 좋음」 */
export function toneOf(v: number | null, good: number, bad: number): Tone {
  if (v === null || !Number.isFinite(v)) return "none";
  if (good >= bad) return v >= good ? "good" : v > bad ? "mid" : "bad";
  return v <= good ? "good" : v < bad ? "mid" : "bad";
}

// ── 막대 · 선 공통 ────────────────────────────────────────────────
export interface Series { name: string; color?: 1 | 2 | 3 | 4; values: number[]; dashed?: boolean; area?: boolean }
const niceMax = (m: number) => {
  if (m <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(m)), n = m / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
};
function useTip() {
  const [tip, setTip] = useState<{ i: number; x: number } | null>(null);
  return { tip, setTip };
}

/**
 * 시간 · 순서가 있는 값 — 선(여러 계열 3개까지) 또는 막대(계열 1개).
 * 한 축만 쓴다. 단위가 다른 값은 차트를 나눈다.
 */
export function Chart({ labels, series, kind = "line", height = 180, fmt = (v) => v.toLocaleString("ko-KR"), xEvery, refLine, ariaLabel }: {
  labels: string[]; series: Series[]; kind?: "line" | "bar"; height?: number; fmt?: (v: number) => string;
  xEvery?: number; refLine?: { value: number; label: string }; ariaLabel: string;
}) {
  const id = useId().replace(/:/g, "");
  const box = useRef<HTMLDivElement>(null);
  const { tip, setTip } = useTip();
  // 그리는 폭 = 실제 칸 폭(글자가 늘어나지 않게)
  const [W, setW] = useState(640);
  useEffect(() => {
    const el = box.current; if (!el) return;
    const ro = new ResizeObserver(() => setW(Math.max(240, Math.round(el.clientWidth))));
    ro.observe(el); return () => ro.disconnect();
  }, []);
  const H = height, L = 52, R = 10, T = 14, B = 24;
  const all = series.flatMap((s) => s.values).concat(refLine ? [refLine.value] : []);
  const max = niceMax(Math.max(0, ...all) * 1.05);
  const n = labels.length;
  const iw = W - L - R, ih = H - T - B;
  const xAt = (i: number) => (kind === "bar" ? L + (iw / n) * (i + 0.5) : L + (n <= 1 ? iw / 2 : (iw * i) / (n - 1)));
  const yAt = (v: number) => T + ih - (v / max) * ih;
  const every = xEvery ?? Math.max(1, Math.ceil(n / Math.max(3, Math.floor(W / 80))));
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => max * f);
  const bw = Math.max(2, Math.min(28, (iw / n) * 0.62));
  const onMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    const i = kind === "bar" ? Math.floor(((px - L) / iw) * n) : Math.round(((px - L) / iw) * (n - 1));
    if (i >= 0 && i < n) setTip({ i, x: (xAt(i) / W) * 100 }); else setTip(null);
  };
  return (
    <div className="cx-chart" ref={box}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={ariaLabel} onMouseMove={onMove} onMouseLeave={() => setTip(null)} width={W} height={H}>
        <defs>
          {series.map((s, k) => (
            <linearGradient key={k} id={`${id}g${k}`} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" className={`cx-s${s.color ?? k + 1}`} stopOpacity=".22" />
              <stop offset="1" className={`cx-s${s.color ?? k + 1}`} stopOpacity="0" />
            </linearGradient>
          ))}
          {/* 막대 질감 — 위는 진하고 아래로 옅게 */}
          <linearGradient id={`${id}b`} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" className={`cx-s${series[0]?.color ?? 1}`} stopOpacity="1" />
            <stop offset="1" className={`cx-s${series[0]?.color ?? 1}`} stopOpacity=".5" />
          </linearGradient>
        </defs>
        {ticks.map((t, k) => (
          <g key={k}>
            <line x1={L} x2={W - R} y1={yAt(t)} y2={yAt(t)} className={k ? "grid" : "base"} />
            <text x={L - 6} y={yAt(t) + 3.5} className="ax" textAnchor="end">{fmt(t)}</text>
          </g>
        ))}
        {labels.map((lb, i) => ((i % every === 0 && n - 1 - i >= every * 0.6) || i === n - 1) && (
          <text key={i} x={xAt(i)} y={H - 6} className="ax" textAnchor={i === n - 1 && kind === "line" ? "end" : "middle"}>{lb}</text>
        ))}
        {refLine && (
          <g>
            <line x1={L} x2={W - R} y1={yAt(refLine.value)} y2={yAt(refLine.value)} className="ref" />
            <text x={W - R} y={yAt(refLine.value) - 4} className="ax ref-t" textAnchor="end">{refLine.label}</text>
          </g>
        )}
        {kind === "bar" && series[0] && series[0].values.map((v, i) => {
          const h = Math.max(v > 0 ? 2 : 0, (v / max) * ih), x = xAt(i) - bw / 2, y = T + ih - h, r = Math.min(4, bw / 2, h);
          return <path key={i} className={`cx-bar cx-f${series[0].color ?? 1}${tip?.i === i ? " on" : ""}`} style={{ fill: `url(#${id}b)` }}
                       d={`M${x},${T + ih} V${y + r} Q${x},${y} ${x + r},${y} H${x + bw - r} Q${x + bw},${y} ${x + bw},${y + r} V${T + ih} Z`} />;
        })}
        {kind === "line" && series.map((s, k) => {
          const pts = s.values.map((v, i) => `${xAt(i).toFixed(1)},${yAt(v).toFixed(1)}`);
          if (!pts.length) return null;
          return (
            <g key={k}>
              {s.area && <path key={`a${s.name}`} className="cx-area" d={`M${xAt(0)},${T + ih} L${pts.join(" L")} L${xAt(s.values.length - 1)},${T + ih} Z`} fill={`url(#${id}g${k})`} />}
              <polyline key={`${s.name}${s.values.length}`} points={pts.join(" ")} pathLength={s.dashed ? undefined : 1} className={`cx-line cx-k${s.color ?? k + 1}${s.dashed ? " dash" : " draw"}`} />
              {!s.dashed && <circle key={`e${s.name}`} cx={xAt(s.values.length - 1)} cy={yAt(s.values[s.values.length - 1])} r={3.5} className={`cx-end cx-f${s.color ?? k + 1}`} />}
            </g>
          );
        })}
        {tip && kind === "line" && (
          <g>
            <line x1={xAt(tip.i)} x2={xAt(tip.i)} y1={T} y2={T + ih} className="cross" />
            {series.map((s, k) => s.values[tip.i] !== undefined && <circle key={k} cx={xAt(tip.i)} cy={yAt(s.values[tip.i])} r={4} className={`cx-dot cx-f${s.color ?? k + 1}`} />)}
          </g>
        )}
      </svg>
      {tip && (
        <div className="cx-tip" style={{ left: `${Math.min(80, Math.max(8, tip.x))}%` }} role="status">
          <b>{labels[tip.i]}</b>
          {series.map((s, k) => s.values[tip.i] !== undefined && (
            <span key={k}><i className={`cx-sw cx-f${s.color ?? k + 1}${s.dashed ? " dash" : ""}`} />{s.name} <em>{fmt(s.values[tip.i])}</em></span>
          ))}
        </div>
      )}
      {series.length > 1 && (
        <div className="cx-legend">{series.map((s, k) => <span key={k}><i className={`cx-sw cx-f${s.color ?? k + 1}${s.dashed ? " dash" : ""}`} />{s.name}</span>)}</div>
      )}
    </div>
  );
}

// ── 가로 막대 (항목 비교) ─────────────────────────────────────────
export function Bars({ rows, fmt = (v) => v.toLocaleString("ko-KR"), share = true, color = 1 }: {
  rows: { label: string; value: number; note?: string; tone?: Tone; shown?: string; faint?: boolean }[]; fmt?: (v: number) => string; share?: boolean; color?: 1 | 2 | 3 | 4;
}) {
  const sorted = useMemo(() => [...rows].sort((a, b) => b.value - a.value), [rows]);
  const max = Math.max(1e-9, ...sorted.map((r) => r.value));
  const total = sorted.reduce((a, r) => a + r.value, 0) || 1;
  if (!sorted.length) return <div className="ed-empty">자료가 없습니다</div>;
  return (
    <div className="cx-bars">
      {sorted.map((r) => (
        <div key={r.label} className={`cx-brow${r.faint ? " faint" : ""}`} title={`${r.label} · ${r.shown ?? fmt(r.value)}${r.note ? ` · ${r.note}` : ""}${r.faint ? " · 30 미만이라 건수로" : ""}`}>
          <span className="lb">{r.label}</span>
          <i><b className={r.tone && r.tone !== "none" ? `t-${r.tone}` : `cx-f${color}`} style={{ width: `${(r.value / max) * 100}%` }} /></i>
          <em>{r.shown ?? fmt(r.value)}{share && <small> · {Math.round((r.value / total) * 100)}%</small>}</em>
        </div>
      ))}
    </div>
  );
}

// ── 한 줄 구성 막대 (고정비 / 변동비 같은 나눔) ─────────────────────
export function Split({ parts, fmt = (v) => v.toLocaleString("ko-KR") }: { parts: { label: string; value: number; color: 1 | 2 | 3 | 4; note?: string }[]; fmt?: (v: number) => string }) {
  const total = parts.reduce((a, p) => a + p.value, 0) || 1;
  return (
    <div className="cx-split">
      <div className="bar" role="img" aria-label={parts.map((p) => `${p.label} ${fmt(p.value)}`).join(", ")}>
        {parts.filter((p) => p.value > 0).map((p) => <i key={p.label} className={`cx-f${p.color}`} style={{ width: `${(p.value / total) * 100}%` }} title={`${p.label} ${fmt(p.value)}`} />)}
      </div>
      <div className="cx-legend">
        {parts.map((p) => <span key={p.label}><i className={`cx-sw cx-f${p.color}`} />{p.label} <b>{fmt(p.value)}</b> <small>{Math.round((p.value / total) * 100)}%{p.note ? ` · ${p.note}` : ""}</small></span>)}
      </div>
    </div>
  );
}

// ── 용어 + 쉬운 설명 + 출처 배지 ─────────────────────────────────
export type Source = "AWS DB" | "AWS 지표" | "Vercel" | "직접 입력" | "계산" | "수집 2차";
export function Term({ term, plain, src }: { term: string; plain: string; src: Source }) {
  return (
    <span className="cx-term" tabIndex={0}>
      {term}<i aria-hidden="true">?</i>
      <span className="pop" role="tooltip"><b>{plain}</b><em className={`cx-src s-${src.replace(/\s/g, "")}`}>{src}</em></span>
    </span>
  );
}
/** 근거 「?」 — 숫자 · 그림 제목 옆. 올리면 계산식과 출처 */
export function Why({ how, src }: { how: string; src?: Source | Source[] }) {
  const ss = src ? (Array.isArray(src) ? src : [src]) : [];
  return (
    <span className="cx-term why" tabIndex={0} aria-label={`근거: ${how}`}>
      <i aria-hidden="true">?</i>
      <span className="pop" role="tooltip"><b>{how}</b>{ss.length > 0 && <span className="cx-srcs">{ss.map((x) => <em key={x} className={`cx-src s-${x.replace(/\s/g, "")}`}>{x}</em>)}</span>}</span>
    </span>
  );
}
export const SrcBadge = ({ src }: { src: Source }) => <em className={`cx-src s-${src.replace(/\s/g, "")}`}>{src}</em>;
