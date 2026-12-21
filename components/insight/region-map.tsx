"use client";

// 지역별 수업 — 실제 시도 경계 지도. 색 진하기 = 최근 7일 수업, 빛 기둥 높이 = 같은 숫자, 물결 = 이번 주 수업이 열린 곳.
//   지도판은 두께(옆면 · 그림자)가 있고, 고르거나 올려 둔 시도는 판에서 떠오른다. 누르면 「제품별 수업 활성」이 그 지역으로 걸러진다.
//   제주는 아래 빈 바다를 줄이려 조금 올려 네모 안에 둔다. 경계: MapSVG(CC BY 4.0) — lib/insight/kr-map.ts
import { useMemo } from "react";
import { KR_CENTER, KR_CREDIT, KR_PATH } from "@/lib/insight/kr-map";
import type { Region } from "@/lib/insight/kr-region";
import type { RegionStat } from "@/lib/insight/map";

const METRO: Region[] = ["서울", "인천", "대전", "세종", "광주", "대구", "울산", "부산"];
const JEJU_UP = 44;
// 이름 자리 — 작은 광역시는 옆 바다 · 빈 곳으로 비껴 서로 겹치지 않게 [x, y, 정렬]
const LABEL: Partial<Record<Region, [number, number, "start" | "middle" | "end"]>> = {
  인천: [92, 146, "end"], 세종: [166, 244, "end"], 대전: [205, 286, "start"], 충남: [108, 222, "middle"],
  울산: [377, 370, "start"], 부산: [368, 414, "start"], 광주: [140, 394, "middle"], 경기: [196, 188, "middle"], 경남: [262, 402, "middle"],
  충북: [262, 262, "middle"], 전남: [120, 474, "middle"],
};

export function RegionMap({ regions, focus, hover, onFocus, onHover, unknown, known, metric = "s7", onFix }: {
  regions: RegionStat[]; focus: Region | null; hover: Region | null; onFocus: (r: Region | null) => void; onHover: (r: Region | null) => void;
  unknown: number; known: number; metric?: "s7" | "s30"; onFix?: () => void;
}) {
  const by = useMemo(() => new Map(regions.map((r) => [r.region, r])), [regions]);
  const top = Math.max(1, ...regions.map((r) => r[metric]));
  const order = (Object.keys(KR_PATH) as Region[]).sort((a, b) => +METRO.includes(a) - +METRO.includes(b));
  const lvl = (r: Region) => { const v = by.get(r)?.[metric] ?? 0; return v ? Math.min(4, 1 + Math.floor((v / top) * 4)) : 0; };
  const pid = (r: Region) => `rm-p${order.indexOf(r)}`;
  const move = (r: Region) => (r === "제주" ? `translate(0,${-JEJU_UP})` : undefined);
  const lifted = hover ?? focus;
  const ranked = [...regions].filter((r) => r[metric] > 0).sort((a, b) => b[metric] - a[metric]).slice(0, 3);

  const act = (r: Region) => {
    const on = focus === r;
    return {
      role: "listitem", tabIndex: 0,
      "aria-label": `${r} — 7일 수업 ${by.get(r)?.s7 ?? 0}회, 학교 ${by.get(r)?.schools ?? 0}곳, 회원 ${by.get(r)?.members ?? 0}명`,
      onClick: () => onFocus(on ? null : r),
      onKeyDown: (e: React.KeyboardEvent) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onFocus(on ? null : r); } },
      onMouseEnter: () => onHover(r), onMouseLeave: () => onHover(null), onFocus: () => onHover(r), onBlur: () => onHover(null),
    };
  };

  return (
    <div className="rm">
      <div className="stage3d rm-stage">
        <svg viewBox="0 -4 524 600" className="rm-svg" role="list" aria-label="지역별 수업 지도">
          <defs>
            {order.map((r) => <path key={r} id={pid(r)} d={KR_PATH[r]} />)}
            {/* 지도판 두께: 위 판을 어둡게 해 아래로 여러 번 겹쳐 옆면을 만들고, 바닥 그림자를 깐다 */}
            {[{ id: "rm-ext", n: 6, s: 1 }, { id: "rm-lift", n: 7, s: 1.8 }].map(({ id, n, s }) => (
              <filter key={id} id={id} x="-10%" y="-10%" width="120%" height="130%">
                <feFlood className="rm-wall" result="wc" />
                <feComposite in="wc" in2="SourceAlpha" operator="in" result="dk" />
                {Array.from({ length: n }, (_, i) => <feOffset key={i} in="dk" dy={(i + 1) * s} result={`o${i}`} />)}
                <feGaussianBlur in="SourceAlpha" stdDeviation={id === "rm-lift" ? 7 : 5} result="sb" />
                <feOffset in="sb" dy={id === "rm-lift" ? 20 : 12} result="so" />
                <feFlood floodColor="#0b1220" floodOpacity={id === "rm-lift" ? 0.3 : 0.2} />
                <feComposite in2="so" operator="in" result="sh" />
                <feMerge>
                  <feMergeNode in="sh" />
                  {Array.from({ length: n }, (_, i) => <feMergeNode key={i} in={`o${n - 1 - i}`} />)}
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            ))}
            <linearGradient id="rm-beam" x1="0" x2="0" y1="1" y2="0">
              <stop offset="0%" className="rm-b0" /><stop offset="100%" className="rm-b1" />
            </linearGradient>
          </defs>

          <rect x="62" y={588 - JEJU_UP - 8} width="98" height="58" rx="8" className="rm-inset" />
          <g filter="url(#rm-ext)" className="rm-board">
            {order.map((r) => (
              <use key={r} href={`#${pid(r)}`} transform={move(r)}
                className={`rm-r l${lvl(r)}${focus === r ? " on" : ""}${focus && focus !== r ? " dim" : ""}`} {...act(r)} />
            ))}
          </g>
          {lifted && (
            <g className="rm-up" filter="url(#rm-lift)" pointerEvents="none">
              <use href={`#${pid(lifted)}`} transform={`translate(0,-7)${move(lifted) ? ` ${move(lifted)}` : ""}`} className={`rm-r l${lvl(lifted)} up`} />
            </g>
          )}

          {/* 빛 기둥 — 바닥 원판 + 위로 옅어지는 기둥. 이번 주 수업이 열린 곳은 물결 */}
          <g className="rm-marks" pointerEvents="none">
            {order.map((r) => {
              const s = by.get(r); const v = s?.[metric] ?? 0; if (!v) return null;
              const [x, y0] = KR_CENTER[r]; const y = (r === "제주" ? y0 - JEJU_UP : y0) - (lifted === r ? 7 : 0);
              const h = 10 + 54 * Math.sqrt(v / top), w = 4 + 6 * Math.sqrt(v / top);
              const dim = focus !== null && focus !== r;
              return (
                <g key={r} className={`rm-mk${dim ? " dim" : ""}`}>
                  {(s?.classes7 ?? 0) > 0 && <ellipse cx={x} cy={y} rx={w * 2.4} ry={w * 1.1} className="rm-ripple" />}
                  <ellipse cx={x} cy={y} rx={w * 1.4} ry={w * 0.6} className="rm-disc" />
                  <rect x={x - w / 2} y={y - h} width={w} height={h} rx={w / 2} fill="url(#rm-beam)" className="rm-beam" />
                  <circle cx={x} cy={y - h} r={w * 0.55} className="rm-tip" />
                </g>
              );
            })}
          </g>

          {/* 이름 · 숫자 — 맨 위 층 */}
          <g className="rm-labels" aria-hidden="true">
            {order.map((r) => {
              const s = by.get(r); const v = s?.[metric] ?? 0;
              const [cx, cy0] = KR_CENTER[r]; const cy = r === "제주" ? cy0 - JEJU_UP : cy0;
              const h = v ? 10 + 54 * Math.sqrt(v / top) : 0;
              const [x, y, a] = LABEL[r] ?? [cx, v ? cy - h - 9 : cy + 4, "middle" as const];
              const dim = focus !== null && focus !== r;
              return (
                <text key={r} x={x} y={y - (lifted === r ? 7 : 0)} className={`rm-lab${METRO.includes(r) ? " metro" : ""}${v ? " has" : ""}${dim ? " dim" : ""} a-${a}`}>
                  <tspan className="n">{r}</tspan>
                  {(v > 0 || (s?.members ?? 0) > 0) && <tspan className={v ? "v" : "v m"} dx="4">{v ? v.toLocaleString() : `회원 ${s!.members}`}</tspan>}
                </text>
              );
            })}
          </g>
        </svg>

        {ranked.length > 0 && (
          <ol className="rm-rank" aria-label="수업 많은 지역">
            {ranked.map((r, i) => (
              <li key={r.region}>
                <button type="button" onClick={() => onFocus(focus === r.region ? null : r.region)} className={focus === r.region ? "on" : ""}>
                  <span className="i">{i + 1}</span><span className="n">{r.region}</span><b>{r[metric]}</b>
                  <span className="bar"><span style={{ width: `${(r[metric] / top) * 100}%` }} /></span>
                </button>
              </li>
            ))}
          </ol>
        )}
      </div>
      <p className="rm-key">
        <span className="ramp"><i className="l1" /><i className="l2" /><i className="l3" /><i className="l4" />{metric === "s7" ? "7" : "30"}일 수업</span>
        <span><i className="pulse" />이번 주 열림</span>
        <span className="note" title={`학교 이름으로 지역을 읽어요 · ${known}곳 읽음${unknown ? ` · ${unknown}곳 모름` : ""}`}>
          {onFix ? <button type="button" className="rm-fix" onClick={onFix}>{unknown ? `모름 ${unknown}곳 정하기` : "지역 정하기"}</button> : unknown ? `모름 ${unknown}곳 · ` : ""}
          {onFix ? " · " : ""}{KR_CREDIT}</span>
      </p>
    </div>
  );
}
