// 입체 구슬 — 흐름판 · 제품 구슬이 함께 쓴다. 바닥 그림자 + 구 그라데이션(왼쪽 위에서 빛) + 반사광 + 테두리.
//   색은 CSS 변수(.orb-* 정지점)라 다크 모드도 따라간다. defs 는 SVG 하나에 한 번(접두어로 id 가 겹치지 않게).
export type OrbTone = "blue" | "red" | "green" | "ink" | "amber" | "gray";
const TONES: OrbTone[] = ["blue", "red", "green", "ink", "amber", "gray"];

export function OrbDefs({ px }: { px: string }) {
  return (
    <>
      {TONES.map((t) => (
        <radialGradient key={t} id={`${px}-${t}`} cx="36%" cy="30%" r="74%" fx="32%" fy="26%" className={`orb-g ${t}`}>
          <stop offset="0%" className="s0" /><stop offset="38%" className="s1" /><stop offset="82%" className="s2" /><stop offset="100%" className="s3" />
        </radialGradient>
      ))}
      <radialGradient id={`${px}-shadow`} cx="50%" cy="50%" r="50%">
        <stop offset="0%" stopColor="#0b1220" stopOpacity=".28" /><stop offset="100%" stopColor="#0b1220" stopOpacity="0" />
      </radialGradient>
      <filter id={`${px}-soft`} x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="3" /></filter>
      <filter id={`${px}-glow`} x="-100%" y="-100%" width="300%" height="300%">
        <feGaussianBlur stdDeviation="2.4" result="b" /><feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
      </filter>
    </>
  );
}

export function Orb({ px, cx, cy, r, tone, ground = true, className }: { px: string; cx: number; cy: number; r: number; tone: OrbTone; ground?: boolean; className?: string }) {
  return (
    <g className={`orb ${tone}${className ? ` ${className}` : ""}`}>
      {ground && <ellipse cx={cx} cy={cy + r * 1.02} rx={r * 0.95} ry={Math.max(3, r * 0.2)} fill={`url(#${px}-shadow)`} className="orb-ground" />}
      <circle cx={cx} cy={cy} r={r} fill={`url(#${px}-${tone})`} className="orb-ball" />
      <ellipse cx={cx - r * 0.3} cy={cy - r * 0.42} rx={r * 0.38} ry={r * 0.22} className="orb-spec" transform={`rotate(-24 ${cx - r * 0.3} ${cy - r * 0.42})`} />
      <circle cx={cx} cy={cy} r={r - 0.6} className="orb-rim" />
    </g>
  );
}
