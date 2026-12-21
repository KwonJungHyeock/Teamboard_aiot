"use client";

// 분석 틀 — 인사이트 분석 탭(유입 · 수업 · 콘텐츠 · 비용·매출)이 모두 같은 뼈대로 보이게 하는 조각.
//   규칙(docs/design/README.md): 박스 색 띠 · 뻔한 박스(카드 줄 · 상자 안 상자) · 글 많음 금지 — scripts/screen/look-audit.mjs 0건.
//   ① 구간 탭: 흐름 줄기(flow-spine) 아래, 핵심 지표 숫자 줄과 같은 모양 — 큰 숫자 · 이름 · 고른 것 밑줄.
//   ② 머리: 구간 이름 + 결론 한 문장(그림 + 말).
//   ③ 숫자 줄: 상자 없이 큰 숫자 + 짧은 이름 + 지난주 대비. 분모는 작게.
//   ④ 단계 막대: 단계마다 남은 사람, 사이의 −n 을 누르면 그 사람 목록.
//   색 규칙: 파랑 계단 = 흐름 순서(구별용), 빨강 · 주황 · 초록 = 상태에만. 숫자는 늘 글자로도 적는다.
import type { ReactNode } from "react";
import type { RunKey, RunPerson, RunStep } from "@/lib/insight/run";
import { Why, type Source } from "./charts";
import { SMALL_N } from "@/lib/insight/analysis";

export type StageKey = "in" | "run" | "content" | "money";
export const STAGES: { key: StageKey; no: number; label: string; q: string; icon: string }[] = [
  { key: "in", no: 1, label: "유입", q: "새 선생님이 들어오나", icon: "M10 4a4 4 0 1 0 0 8a4 4 0 1 0 0-8M3 20c0-3.9 3.1-7 7-7s7 3.1 7 7M19 7v6M16 10h6" },
  { key: "run", no: 2, label: "수업", q: "가입한 선생님이 실제로 수업까지 가나", icon: "M3 4h18v12H3zM8 20h8M12 16v4M10 7.5v5l4.3-2.5z" },
  { key: "content", no: 3, label: "콘텐츠", q: "우리 콘텐츠가 끝까지 쓰이나", icon: "M4 5h7a2 2 0 0 1 2 2v12a2 2 0 0 0-2-2H4zM20 5h-7a2 2 0 0 0-2 2v12a2 2 0 0 1 2-2h7z" },
  { key: "money", no: 4, label: "비용·매출", q: "쓰는 만큼 비용이 얼마고, 돈이 되나", icon: "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M7.5 8.5l2 7l2.5-6l2.5 6l2-7M7 12h10" },
];
export type Tone = "good" | "mid" | "bad" | "none";
export interface Delta { text: string; tone: Tone }

function ToneIcon({ tone }: { tone: Tone }) {
  const d = tone === "good" ? "M5 12.5l4.5 4.5L19 7.5" : tone === "bad" ? "M12 4l9 16H3zM12 10v4M12 17.2v.3" : tone === "mid" ? "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M12 8v5M12 16.2v.3" : "";
  return d ? <svg viewBox="0 0 24 24" className="an-ti" aria-hidden="true"><path d={d} /></svg> : null;
}
export function Ico({ d, cls = "an-ico" }: { d: string; cls?: string }) {
  return <svg viewBox="0 0 24 24" className={cls} aria-hidden="true"><path d={d} /></svg>;
}
export const DeltaTag = ({ d }: { d?: Delta }) => (d ? <span className={`an-delta ${d.tone}`}>{d.text}</span> : null);

// ① 구간 탭 — 핵심 지표의 숫자 줄과 같은 모양(상자 없이 큰 숫자 · 이름 · 고른 것 밑줄). 위의 흐름 줄기가 단계 그림을 맡는다.
export function StageStrip({ current, values, onGo }: {
  current: StageKey | null;
  values: Record<StageKey, { value: string; unit: string; what: string; delta?: Delta; alert?: string }>;
  onGo: (k: StageKey) => void;
}) {
  return (
    <nav className="kp-nums an-tabs" aria-label="분석 네 구간, 유입에서 비용·매출까지">
      {STAGES.map((s) => {
        const v = values[s.key], on = current === s.key;
        return (
          <button key={s.key} type="button" className={`kp-num${on ? " on" : ""}`} aria-current={on ? "page" : undefined} onClick={() => onGo(s.key)}
            title={s.q} aria-label={`${s.no} ${s.label}, ${v.what} ${v.value}${v.unit}${v.alert ? `, ${v.alert}` : ""}`}>
            <b className="tn">{v.value}<small>{v.unit}</small><DeltaTag d={v.delta} /></b>
            <span>{s.no} {s.label}</span>
            <small>{v.what}{v.alert && <em className="an-alert"> · {v.alert}</em>}</small>
          </button>
        );
      })}
    </nav>
  );
}

// ② 머리 — 구간 이름 + 결론 한 문장(상자 · 띠 없이 그림 + 말)
export function AnHead({ stage, verdict }: { stage: StageKey; verdict: { text: ReactNode; tone: Tone; act?: ReactNode } }) {
  const s = STAGES.find((x) => x.key === stage)!;
  return (
    <header className={`an-head st${s.no}`}>
      <h2 className="an-q"><span className="an-node sm"><Ico d={s.icon} /></span>{s.no} {s.label}</h2>
      <p className={`an-verdict ${verdict.tone}`} role="status"><ToneIcon tone={verdict.tone} /><span>{verdict.text}</span>{verdict.act}</p>
    </header>
  );
}

// ③ 숫자 줄 — 상자 없이 큰 숫자 + 작은 이름. 분모는 작게 한 번.
/** how — 계산식(근거 「?」에 나온다) · src — 출처 */
export interface Metric { label: string; value: string; unit?: string; base?: string; delta?: Delta; hero?: boolean; pending?: string; how?: string; src?: Source | Source[] }
export function MetricCards({ items }: { items: Metric[] }) {
  return (
    <dl className="an-nums">
      {items.map((m) => (
        <div key={m.label} className={`an-num${m.hero ? " hero" : ""}${m.pending ? " pend" : ""}`} title={m.base}>
          <dt>{m.label}{m.how && !m.pending && <Why how={m.how} src={m.src} />}</dt>
          <dd>{m.pending ? <span className="an-pend">{m.pending}</span> : <><strong>{m.value}</strong>{m.unit && <small>{m.unit}</small>}<DeltaTag d={m.delta} /></>}</dd>
          {m.base && !m.pending && <dd className="base">{m.base}</dd>}
        </div>
      ))}
    </dl>
  );
}

// ④ 단계 막대 — 단계 사이 숫자(−n명)를 누르면 그 사람들. 가장 많이 멈춘 곳만 빨간 그림 + 말.
export function StepFunnel({ steps, worst, selected, onSelect }: {
  steps: RunStep[]; worst: RunKey | null; selected: RunKey | null; onSelect: (k: RunKey | null) => void;
}) {
  const first = steps.find((s) => s.n !== null)?.n ?? 0;
  let prev: RunStep | null = null;
  return (
    <ol className="an-fun" aria-label="수업 실행 단계">
      {steps.map((s) => {
        const p = prev; if (s.n !== null) prev = s;
        const pend = s.n === null;
        const drop = !pend && p && p.n !== null ? p.n - s.n! : null;
        const lost = drop !== null && p!.n ? Math.round((drop / p!.n) * 100) : 0;
        const isWorst = worst === s.key, sel = selected === s.key;
        return (
          <li key={s.key} className={`${pend ? "pend" : ""}${isWorst ? " worst" : ""}`} title={s.hint}>
            {drop !== null && drop > 0 && (
              <button type="button" className={`an-drop${isWorst ? " worst" : ""}${sel ? " on" : ""}`} onClick={() => onSelect(sel ? null : s.key)} aria-pressed={sel}
                title={`${p!.label} → ${s.label}${s.days !== null ? ` · 걸린 날 가운데값 ${s.days}일` : ""}`}
                aria-label={`${p!.label}에서 ${s.label} 사이 ${drop}명 멈춤${isWorst ? ", 가장 많이 멈춘 곳" : ""}. 누르면 목록`}>
                {isWorst && <ToneIcon tone="bad" />}<b>−{drop.toLocaleString()}</b><small>{lost}%</small>{isWorst && <em>가장 많이 멈춤</em>}
                <svg viewBox="0 0 24 24" className="an-ti chev" aria-hidden="true"><path d={sel ? "M6 15l6-6l6 6" : "M6 9l6 6l6-6"} /></svg>
              </button>
            )}
            <div className="an-step">
              <span className="nm"><i>{s.no}</i>{s.label}</span>
              <span className="tr">{pend ? <span className="hatch">{s.pending}</span>
                : <span className="br" style={{ width: `${first ? Math.max(1.5, (s.n! / first) * 100) : 0}%` }} />}</span>
              <span className="nu">{pend ? "수집 전" : <><strong>{s.n!.toLocaleString()}</strong><small>{first ? `${Math.round((s.n! / first) * 100)}%` : ""}</small></>}</span>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

// 나눠 보기 — 묶음(가입 달 · 제품 · 가입 유형)마다 단계별 도달률. 5명 미만은 %가 흔들려 사람 수만.
export function Breakdown({ cols, rows, worst }: {
  cols: { key: RunKey; label: string }[]; rows: { label: string; base: number; vals: (number | null)[] }[]; worst: RunKey | null;
}) {
  return (
    <div className="an-bd-wrap">
      <table className="an-bd">
        <thead><tr><th /><th>가입</th>{cols.map((c) => <th key={c.key} className={worst === c.key ? "worst" : ""}>{c.label}</th>)}</tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.label} className={r.base < SMALL_N ? "few" : undefined}>
              <th title={r.base < SMALL_N ? `${SMALL_N}명 미만, 비율 대신 사람 수` : undefined}>{r.label}</th><td className="n">{r.base}명</td>
              {r.vals.map((v, i) => {
                if (v === null) return <td key={i} className="na">없음</td>;
                // 잡음 규칙(lib/insight/metric-catalog.ts): 30명 미만 달은 사람 수로 적고 색은 옅게 — 모양만 보이게
                const pc = r.base ? v / r.base : 0, lv = r.base < 5 ? -1 : Math.min(4, Math.floor(pc * 5));
                const few = r.base < SMALL_N;
                return <td key={i} className={`h${lv}${worst === cols[i].key ? " worst" : ""}`} title={`${r.label} · ${cols[i].label} ${v}명 / ${r.base}명 (${Math.round(pc * 100)}%)`}>
                  {few ? `${v}명` : `${Math.round(pc * 100)}%`}<small>{few ? "" : `${v}명`}</small></td>;
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// 멈춘 사람 목록
export function PeopleList({ title, people, now, max = 8, onContact }: { title: string; people: RunPerson[]; now: number; max?: number; onContact?: (p: RunPerson) => void }) {
  const ago = (iso: string | null) => (iso ? `${Math.max(0, Math.floor((now - Date.parse(iso)) / 86_400_000))}일 전` : "없음");
  return (
    <div className="an-people">
      <p className="an-people-h"><b>{title}</b> <span>{people.length}명</span></p>
      <ul>
        {people.slice(0, max).map((p) => (
          <li key={p.id}>
            <span className="who"><b>{p.name || `회원 #${p.id}`}</b><small>{p.school || p.email || "없음"}</small></span>
            <span className="d" title="가입">가입 {ago(p.signedAt)}</span>
            <span className="d" title="마지막 접속">접속 {ago(p.lastLoginAt)}</span>
            {onContact && <button type="button" className="ed-btn sm" onClick={() => onContact(p)}>연락</button>}
          </li>
        ))}
      </ul>
      {people.length > max && <p className="an-note">+{people.length - max}명</p>}
    </div>
  );
}

export const Pending = ({ children }: { children: ReactNode }) => <span className="an-pend-b">{children}</span>;
