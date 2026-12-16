"use client";

// 지역별 수업 — 시도 17곳을 지도 모양 칸으로 놓고, 칸을 블록처럼 세운다(높이 = 최근 7일 수업).
//   이번 주 수업이 열린 곳은 윗면에서 물결. 누르면 그 지역으로 「제품별 수업 활성」이 걸러지고, 올려 두면 미리 보인다.
//   위치는 실제 지도를 줄인 칸 지도(타일 맵) — 서쪽이 왼쪽, 북쪽이 위. 이름은 맨 위 층에 따로 그려 앞 블록에 가리지 않는다.
import type { Region } from "@/lib/kr-region";
import type { RegionStat } from "@/lib/platform-map";

const GRID: Record<Region, [number, number]> = {
  인천: [0, 0], 서울: [1, 0], 경기: [2, 0], 강원: [3, 0],
  충남: [0, 1], 세종: [1, 1], 충북: [2, 1], 경북: [3, 1],
  전북: [0, 2], 대전: [1, 2], 대구: [2, 2], 울산: [3, 2],
  광주: [0, 3], 전남: [1, 3], 경남: [2, 3], 부산: [3, 3],
  제주: [0, 4],
};
const TW = 92, GAP = 10, DX = 26, DY = 20, ROWS = 5, MAXH = 62, ROWH = DY + GAP + 20;

export function RegionBlocks({ regions, focus, onFocus, onHover, unknown, known, metric = "s7" }: {
  regions: RegionStat[]; focus: Region | null; onFocus: (r: Region | null) => void; onHover: (r: Region | null) => void;
  unknown: number; known: number; metric?: "s7" | "s30";
}) {
  const top = Math.max(1, ...regions.map((r) => r[metric]));
  const W = 4 * (TW + GAP) + (ROWS - 1) * DX + 40, H = ROWS * ROWH + MAXH + 50;
  // 뒤 줄(북쪽)부터, 왼쪽부터 — 앞 블록이 뒤 블록을 가린다
  const cells = [...regions].sort((a, b) => GRID[a.region][1] - GRID[b.region][1] || GRID[a.region][0] - GRID[b.region][0]).map((r) => {
    const [c, row] = GRID[r.region];
    const v = r[metric];
    const h = v ? 8 + (MAXH - 8) * Math.sqrt(v / top) : 4;
    const bx = 20 + c * (TW + GAP) + (ROWS - 1 - row) * DX, by = MAXH + 34 + row * ROWH;
    const y = by - h;
    return {
      r, v, bx, by, y, lvl: v ? Math.min(4, 1 + Math.floor((v / top) * 4)) : 0, on: focus === r.region, dim: focus !== null && focus !== r.region,
      cx: bx + TW / 2 + DX / 2, cy: y - DY / 2,
    };
  });
  const act = (r: Region, on: boolean) => ({
    onClick: () => onFocus(on ? null : r),
    onKeyDown: (e: React.KeyboardEvent) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onFocus(on ? null : r); } },
    onMouseEnter: () => onHover(r), onMouseLeave: () => onHover(null), onFocus: () => onHover(r), onBlur: () => onHover(null),
  });
  return (
    <div className="rb">
      <div className="stage3d"><svg viewBox={`0 0 ${W} ${H}`} className="rb-svg" role="list" aria-label="지역별 수업">
        {cells.map(({ r, bx, by, y, lvl, on, dim, cx, cy }) => (
          <g key={r.region} role="listitem" tabIndex={0} className={`rb-cell l${lvl}${on ? " on" : ""}${dim ? " dim" : ""}`}
             aria-label={`${r.region} — 7일 수업 ${r.s7}회, 학교 ${r.schools}곳, 회원 ${r.members}명`} {...act(r.region, on)}>
            <ellipse cx={bx + TW / 2 + DX / 2} cy={by - DY / 2 + 4} rx={TW * 0.62} ry={DY * 0.9} className="rb-shadow" />
            <path d={`M${bx},${y} L${bx + TW},${y} L${bx + TW},${by} L${bx},${by} Z`} className="rb-front" />
            <path d={`M${bx + TW},${y} L${bx + TW + DX},${y - DY} L${bx + TW + DX},${by - DY} L${bx + TW},${by} Z`} className="rb-side" />
            <path d={`M${bx},${y} L${bx + TW},${y} L${bx + TW + DX},${y - DY} L${bx + DX},${y - DY} Z`} className="rb-top" />
            {r.classes7 > 0 && <ellipse cx={cx} cy={cy} rx={TW * 0.32} ry={DY * 0.36} className="rb-pulse" />}
          </g>
        ))}
        {/* 이름 · 숫자 — 맨 위 층 */}
        <g className="rb-labels" aria-hidden="true">
          {cells.map(({ r, v, lvl, dim, cx, cy }) => (
            <g key={r.region} className={`rb-lab l${lvl}${dim ? " dim" : ""}`}>
              <text x={cx} y={cy - 1} className="rb-name">{r.region}</text>
              {(v > 0 || r.members > 0) && <text x={cx} y={cy + 13} className="rb-val">{v ? `${v}회` : `회원 ${r.members}`}</text>}
            </g>
          ))}
        </g>
      </svg></div>
      <p className="rb-key">
        <span>블록 높이 = 최근 {metric === "s7" ? "7" : "30"}일 수업</span>
        <span><i className="pulse" />이번 주 수업 열림</span>
        <span className="note">학교 이름으로 지역을 읽습니다 · {known}곳 읽음{unknown ? ` · ${unknown}곳 모름` : ""}</span>
      </p>
    </div>
  );
}
