"use client";

// 제품별 수업 활성 — 제품(키트) 하나 = 진열대 위 구슬 하나.
//   크기 = 최근 30일 수업, 색 = 활성 지수(평소 한 주 대비 이번 주), 물결 빠르기 = 활성 지수.
//   누르면 그 제품으로 「지역별 수업」이 걸러지고, 올려 두기만 해도 미리 보인다.
import { useEffect, useRef, useState } from "react";
import { Orb, OrbDefs, type OrbTone } from "./orb";
import type { KitStat } from "@/lib/platform-map";

const tier = (k: KitStat): { tone: OrbTone; label: string; cls: string } =>
  k.s30 === 0 ? { tone: "gray", label: "수업 없음", cls: "none" }
  : k.index >= 130 ? { tone: "amber", label: "평소보다 활발", cls: "hot" }
  : k.index >= 70 ? { tone: "blue", label: "평소만큼", cls: "ok" }
  : { tone: "gray", label: "평소보다 조용", cls: "cool" };
const short = (s: string, n = 9) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

export function KitOrbs({ kits, focus, onFocus, onHover, max = 6 }: {
  kits: KitStat[]; focus: number | null; onFocus: (id: number | null) => void; onHover: (id: number | null) => void; max?: number;
}) {
  // 좁은 화면은 구슬 수를 줄여 글자가 작아지지 않게
  const wrap = useRef<HTMLDivElement>(null);
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const el = wrap.current; if (!el) return;
    const ro = new ResizeObserver(([e]) => setNarrow(e.contentRect.width < 520)); ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const shown = kits.slice(0, narrow ? Math.min(max, 3) : max);
  const rest = kits.length - shown.length;
  if (!shown.length) return <p className="ko-empty">최근 30일 수업이 열린 제품이 아직 없습니다.</p>;
  const W = narrow ? 390 : 640, H = 300, top = Math.max(1, ...shown.map((k) => k.s30));
  const slot = W / shown.length;
    return (
    <div className="ko" ref={wrap}>
      <div className="stage3d"><svg viewBox={`0 0 ${W} ${H}`} className="ko-svg" role="list" aria-label="제품별 수업 활성">
        <defs><OrbDefs px="ko" />
          <linearGradient id="ko-shelf" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" className="ko-sh0" /><stop offset="100%" className="ko-sh1" /></linearGradient>
        </defs>
        {/* 진열대 — 구슬이 놓이는 바닥 */}
        <path d={`M10,${H - 74} L${W - 10},${H - 74} L${W - 34},${H - 56} L34,${H - 56} Z`} fill="url(#ko-shelf)" className="ko-shelf" />
        {shown.map((k, i) => {
          const r = Math.min(slot / 2 - 8, 16 + 40 * Math.sqrt(k.s30 / top));
          const cx = slot * i + slot / 2, cy = H - 74 - r + 2;
          const t = tier(k), on = focus === k.id, dim = focus !== null && !on;
          const speed = Math.max(0.9, 3.4 - Math.min(2.4, k.index / 80));
          return (
            <g key={k.id} role="listitem" tabIndex={0} className={`ko-kit ${t.cls}${on ? " on" : ""}${dim ? " dim" : ""}`}
               aria-label={`${k.name} — 7일 수업 ${k.s7}회, 30일 ${k.s30}회, 평소의 ${k.index}% (${t.label})`}
               onClick={() => onFocus(on ? null : k.id)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onFocus(on ? null : k.id); } }}
               onMouseEnter={() => onHover(k.id)} onMouseLeave={() => onHover(null)} onFocus={() => onHover(k.id)} onBlur={() => onHover(null)}>
              <rect x={cx - slot / 2} y={0} width={slot} height={H} className="ko-hit" />
              {k.s7 > 0 && <circle cx={cx} cy={cy} r={r} className="ko-ripple" style={{ animationDuration: `${speed}s`, animationDelay: `${(i * 0.4) % 2}s` }} />}
              <g className="ko-ball" style={{ transformOrigin: `${cx}px ${cy + r}px` }}><Orb px="ko" cx={cx} cy={cy} r={r} tone={t.tone} /></g>
              {on && <circle cx={cx} cy={cy} r={r + 6} className="ko-ring" />}
              <text x={cx} y={cy - r - 10} className="ko-idx">{k.s30 ? `${k.index}%` : "–"}</text>
              <text x={cx} y={H - 34} className="ko-name">{short(k.name)}</text>
              <text x={cx} y={H - 16} className="ko-sub">7일 {k.s7}회 · 교사 {k.teachers}</text>
            </g>
          );
        })}
      </svg></div>
      <p className="ko-key">
        <span><i className="hot" />평소보다 활발(130%↑)</span><span><i className="ok" />평소만큼</span><span><i className="cool" />조용(70%↓)</span>
        <span className="note">% = 이번 주 수업 ÷ 평소 한 주{rest > 0 ? ` · 그 밖 ${rest}개` : ""}</span>
      </p>
    </div>
  );
}
