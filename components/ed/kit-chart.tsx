"use client";

// 제품별 수업 활성 — 제품(키트) 한 줄 = 그래프 한 줄.
//   ① 4주 막대: 주별 수업(맨 오른쪽 = 이번 주). 3 · 4주 전은 30일 합에서 어림해 옅게.
//   ② 30일 막대: 길이 = 30일 수업(제품끼리 비교), 진한 앞부분 = 그중 이번 주.
//   ③ 평소 대비: 이번 주 ÷ 평소 한 주. 130%↑ 활발 · 70%↓ 조용.
//   누르면 그 제품으로 「지역별 수업」 지도가 걸러지고, 올려 두기만 해도 미리 보인다.
import type { KitStat } from "@/lib/platform-map";

const tier = (k: KitStat) =>
  k.s30 === 0 ? { label: "수업 없음", cls: "none" }
  : k.index >= 130 ? { label: "활발", cls: "hot" }
  : k.index >= 70 ? { label: "평소만큼", cls: "ok" }
  : { label: "조용", cls: "cool" };

// 제품 이름은 「시리즈, 제품(코드)」 꼴이 많아 그래프에는 제품 부분만 — 전체 이름은 툴팁
const shortKit = (n: string) => {
  const t = n.replace(/\s*\([^)]*\)\s*/g, " ").trim().split(/,\s*/).pop() || n;
  return t.length > 14 ? `${t.slice(0, 13)}…` : t;
};

function Weeks({ w }: { w: number[] }) {
  const top = Math.max(1, ...w);
  return (
    <svg viewBox="0 0 64 30" className="kc-weeks" aria-hidden="true">
      <line x1="0" x2="64" y1="29.5" y2="29.5" className="kc-base" />
      {w.map((v, i) => {
        const h = v ? Math.max(2, (v / top) * 26) : 1;
        return <rect key={i} x={i * 16 + 2} y={29 - h} width={12} height={h} rx={2} className={`kc-wk w${i}`} />;
      })}
    </svg>
  );
}

export function KitChart({ kits, focus, onFocus, onHover, max = 6 }: {
  kits: KitStat[]; focus: number | null; onFocus: (id: number | null) => void; onHover: (id: number | null) => void; max?: number;
}) {
  const shown = kits.slice(0, max);
  const rest = kits.length - shown.length;
  if (!shown.length) return <p className="kc-empty">최근 30일 수업이 열린 제품이 아직 없습니다.</p>;
  const top = Math.max(1, ...shown.map((k) => k.s30));
  const sum7 = shown.reduce((a, k) => a + k.s7, 0), sum30 = shown.reduce((a, k) => a + k.s30, 0);
  const allIdx = sum30 ? Math.round((sum7 / (sum30 / (30 / 7))) * 100) : 0;
  return (
    <div className="kc">
      <dl className="kc-sum">
        <div><dt>이번 주 수업</dt><dd>{sum7.toLocaleString()}</dd></div>
        <div><dt>평소 한 주</dt><dd>{Math.round(sum30 / (30 / 7)).toLocaleString()}</dd></div>
        <div className={allIdx >= 130 ? "hot" : allIdx < 70 ? "cool" : "ok"}><dt>평소 대비</dt><dd>{allIdx}%</dd></div>
      </dl>
      <div className="kc-head" aria-hidden="true"><span>제품</span><span>4주 흐름</span><span>30일 · 진한 곳 이번 주</span><span>평소 대비</span></div>
      <ul className="kc-rows">
        {shown.map((k) => {
          const t = tier(k), on = focus === k.id, dim = focus !== null && !on;
          const w30 = (k.s30 / top) * 100, w7 = k.s30 ? Math.min(100, (k.s7 / k.s30) * 100) : 0;
          const gauge = Math.min(200, k.index) / 2; // 0~100% 폭에 0~200%
          return (
            <li key={k.id}>
              <button type="button" className={`kc-row ${t.cls}${on ? " on" : ""}${dim ? " dim" : ""}`} aria-pressed={on}
                aria-label={`${k.name} — 이번 주 ${k.s7}회, 30일 ${k.s30}회, 평소의 ${k.index}% (${t.label}), 교사 ${k.teachers}명`}
                onClick={() => onFocus(on ? null : k.id)}
                onMouseEnter={() => onHover(k.id)} onMouseLeave={() => onHover(null)} onFocus={() => onHover(k.id)} onBlur={() => onHover(null)}>
                <span className="kc-name" title={k.name}><b>{shortKit(k.name)}</b><small>교사 {k.teachers}{k.holders ? ` · 이용권 ${k.holders}` : ""}</small></span>
                <Weeks w={k.weeks} />
                <span className="kc-bar">
                  <span className="kc-track"><span className="kc-30" style={{ width: `${w30}%` }}><span className="kc-7" style={{ width: `${w7}%` }} /></span></span>
                  <span className="kc-num"><b>{k.s7}</b> / {k.s30}회</span>
                </span>
                <span className="kc-idx">
                  <b>{k.s30 ? `${k.index}%` : "–"}</b>
                  <span className="kc-gauge"><span style={{ width: `${gauge}%` }} /><i /></span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <p className="kc-key">
        <span><i className="hot" />활발 130%↑</span><span><i className="ok" />평소만큼</span><span><i className="cool" />조용 70%↓</span>
        <span className="note" title="눈금 가운데 = 평소(100%) · 3·4주 전은 30일 합에서 어림">{rest > 0 ? `그 밖 ${rest}개` : "가운데 = 평소"}</span>
      </p>
    </div>
  );
}
