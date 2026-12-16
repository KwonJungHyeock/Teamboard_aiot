"use client";

// 분석 틀 — 고객 분석 탭(유입 · 수업 · 콘텐츠 · 비용·매출)이 모두 같은 뼈대로 보이게 하는 조각.
//   ① 흐름 띠: 모든 탭 맨 위. 네 구간을 번호 · 그림 · 이름으로 구별하고, 흐름 순서대로 파랑이 진해진다.
//      구간마다 대표 숫자 + 지난주 대비, 「끊긴 곳」은 빨간 표. 누르면 그 탭으로.
//   ② 질문 머리: 탭이 답하는 질문 한 문장 + 자동 결론 한 줄(좋음 · 주의 · 나쁨은 색 + 그림 + 말로).
//   ③ 숫자 카드: 값 · 단위 · 분모(몇 명 중) · 지난주 대비를 늘 같은 자리에.
//   ④ 단계 막대: 단계마다 남은 사람, 단계 사이 「멈춘 사람」— 누르면 그 사람 목록.
//   색 규칙: 파랑 계단 = 흐름 순서(구별용), 빨강 · 주황 · 초록 = 상태에만. 숫자는 늘 글자로도 적는다.
import type { ReactNode } from "react";
import type { RunKey, RunPerson, RunStep } from "@/lib/platform-run";

export type StageKey = "in" | "run" | "content" | "money";
export const STAGES: { key: StageKey; no: number; label: string; q: string; icon: string }[] = [
  { key: "in", no: 1, label: "유입", q: "새 선생님이 들어오나", icon: "M10 4a4 4 0 1 0 0 8a4 4 0 1 0 0-8M3 20c0-3.9 3.1-7 7-7s7 3.1 7 7M19 7v6M16 10h6" },
  { key: "run", no: 2, label: "수업", q: "가입한 선생님이 실제로 수업까지 가나", icon: "M3 4h18v12H3zM8 20h8M12 16v4M10 7.5v5l4.3-2.5z" },
  { key: "content", no: 3, label: "콘텐츠", q: "우리 콘텐츠가 끝까지 쓰이나", icon: "M4 5h7a2 2 0 0 1 2 2v12a2 2 0 0 0-2-2H4zM20 5h-7a2 2 0 0 0-2 2v12a2 2 0 0 1 2-2h7z" },
  { key: "money", no: 4, label: "비용·매출", q: "쓰는 만큼 비용이 얼마고, 돈이 되나", icon: "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M7.5 8.5l2 7l2.5-6l2.5 6l2-7M7 12h10" },
];
export type Tone = "good" | "mid" | "bad" | "none";
export interface Delta { text: string; tone: Tone }

const TONE_WORD: Record<Tone, string> = { good: "좋음", mid: "주의", bad: "나쁨", none: "" };
function ToneIcon({ tone }: { tone: Tone }) {
  const d = tone === "good" ? "M5 12.5l4.5 4.5L19 7.5" : tone === "bad" ? "M12 4l9 16H3zM12 10v4M12 17.2v.3" : tone === "mid" ? "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M12 8v5M12 16.2v.3" : "";
  return d ? <svg viewBox="0 0 24 24" className="an-ti" aria-hidden="true"><path d={d} /></svg> : null;
}
export function Ico({ d, cls = "an-ico" }: { d: string; cls?: string }) {
  return <svg viewBox="0 0 24 24" className={cls} aria-hidden="true"><path d={d} /></svg>;
}
export const DeltaTag = ({ d }: { d?: Delta }) => (d ? <span className={`an-delta ${d.tone}`}>{d.text}</span> : null);

// ① 흐름 띠
export function StageStrip({ current, values, onGo }: {
  current: StageKey | null;
  values: Record<StageKey, { value: string; unit: string; what: string; delta?: Delta; alert?: string }>;
  onGo: (k: StageKey) => void;
}) {
  return (
    <nav className="an-strip" aria-label="고객 흐름 — 유입에서 비용·매출까지">
      {STAGES.map((s, i) => {
        const v = values[s.key], on = current === s.key;
        return (
          <button key={s.key} type="button" className={`an-st st${s.no}${on ? " on" : ""}${v.alert ? " alert" : ""}`} aria-current={on ? "page" : undefined} onClick={() => onGo(s.key)}>
            <span className="an-st-h"><i className="an-no">{s.no}</i><Ico d={s.icon} /><b>{s.label}</b></span>
            <span className="an-st-v"><strong>{v.value}</strong><small>{v.unit}</small><DeltaTag d={v.delta} /></span>
            <span className="an-st-w">{v.what}</span>
            {v.alert && <span className="an-st-a"><ToneIcon tone="bad" />{v.alert}</span>}
            {i < STAGES.length - 1 && <span className="an-arrow" aria-hidden="true" />}
          </button>
        );
      })}
    </nav>
  );
}

// ② 질문 머리 + 결론
export function AnHead({ stage, verdict, src }: { stage: StageKey; verdict: { text: ReactNode; tone: Tone; act?: ReactNode }; src?: ReactNode }) {
  const s = STAGES.find((x) => x.key === stage)!;
  return (
    <header className={`an-head st${s.no}`}>
      <p className="an-q"><i className="an-no">{s.no}</i>{s.label} <span>— {s.q}?</span>{src && <em className="an-src">{src}</em>}</p>
      <div className={`an-verdict ${verdict.tone}`} role="status">
        <ToneIcon tone={verdict.tone} />
        {verdict.tone !== "none" && <b className="w">{TONE_WORD[verdict.tone]}</b>}
        <p>{verdict.text}</p>
        {verdict.act}
      </div>
    </header>
  );
}

// ③ 숫자 카드
export interface Metric { label: string; value: string; unit?: string; base?: string; delta?: Delta; hero?: boolean; pending?: string }
export function MetricCards({ items }: { items: Metric[] }) {
  return (
    <div className="an-cards">
      {items.map((m) => (
        <div key={m.label} className={`an-card${m.hero ? " hero" : ""}${m.pending ? " pend" : ""}`}>
          <span className="lb">{m.label}</span>
          {m.pending
            ? <span className="an-pend">{m.pending}</span>
            : <span className="v"><strong>{m.value}</strong>{m.unit && <small>{m.unit}</small>}</span>}
          <span className="ft">{m.base && <span className="base">{m.base}</span>}<DeltaTag d={m.delta} /></span>
        </div>
      ))}
    </div>
  );
}

// ④ 단계 막대 — 단계 사이에 「멈춘 사람」 줄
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
        const keep = !pend && p && p.n ? s.n! / p.n : null;
        const drop = !pend && p && p.n !== null ? p.n - s.n! : null;
        const isWorst = worst === s.key, sel = selected === s.key;
        return (
          <li key={s.key} className={pend ? "pend" : ""}>
            {drop !== null && (
              <button type="button" className={`an-drop${isWorst ? " worst" : ""}${sel ? " on" : ""}`} disabled={!drop}
                onClick={() => onSelect(sel ? null : s.key)} aria-pressed={sel}
                aria-label={`${p!.label}에서 ${s.label} 사이 ${drop}명 멈춤${isWorst ? ", 가장 많이 끊긴 곳" : ""}`}>
                <span className="ln" aria-hidden="true" />
                <span className="tx"><b>−{drop.toLocaleString()}명</b> 여기서 멈춤{keep !== null && <small> · {Math.round((1 - keep) * 100)}% 빠짐</small>}
                  {s.days !== null && <small> · 걸린 날 가운데값 {s.days}일</small>}</span>
                {isWorst && <span className="tag"><ToneIcon tone="bad" />가장 많이 끊긴 곳</span>}
                {drop > 0 && <span className="go">{sel ? "목록 닫기" : "누구인지 보기"}</span>}
              </button>
            )}
            <div className="an-step">
              <span className="nm"><i className="an-no sm">{s.no}</i><b>{s.label}</b><small>{s.hint}</small></span>
              <span className="tr">{pend
                ? <span className="hatch">{s.pending}</span>
                : <span className="br" style={{ width: `${first ? Math.max(1.5, (s.n! / first) * 100) : 0}%` }} />}</span>
              <span className="nu">{pend ? <em>—</em> : <><strong>{s.n!.toLocaleString()}</strong><small>명</small></>}
                {!pend && first > 0 && <small className="pc">처음의 {Math.round((s.n! / first) * 100)}%</small>}</span>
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
        <thead><tr><th>묶음</th><th>가입</th>{cols.map((c) => <th key={c.key} className={worst === c.key ? "worst" : ""}>{c.label}</th>)}</tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.label}>
              <th>{r.label}</th><td className="n">{r.base}명</td>
              {r.vals.map((v, i) => {
                if (v === null) return <td key={i} className="na">—</td>;
                const pc = r.base ? v / r.base : 0, lv = r.base < 5 ? -1 : Math.min(4, Math.floor(pc * 5));
                return <td key={i} className={`h${lv}${worst === cols[i].key ? " worst" : ""}`} title={`${r.label} · ${cols[i].label} ${v}명 / ${r.base}명`}>
                  {r.base < 5 ? `${v}명` : `${Math.round(pc * 100)}%`}<small>{r.base < 5 ? "" : `${v}명`}</small></td>;
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="an-note">칸 = 그 묶음 가입자 중 이 단계까지 온 비율 · 진할수록 많이 옴 · 5명 미만 묶음은 사람 수만</p>
    </div>
  );
}

// 멈춘 사람 목록
export function PeopleList({ title, people, now, max = 8, onContact }: { title: string; people: RunPerson[]; now: number; max?: number; onContact?: (p: RunPerson) => void }) {
  const ago = (iso: string | null) => (iso ? `${Math.max(0, Math.floor((now - Date.parse(iso)) / 86_400_000))}일 전` : "없음");
  return (
    <div className="an-people">
      <p className="an-people-h"><b>{title}</b> <span>{people.length}명 · 최근 가입 순</span></p>
      <ul>
        {people.slice(0, max).map((p) => (
          <li key={p.id}>
            <span className="who"><b>{p.name || "(이름 없음)"}</b><small>{p.school || p.email}</small></span>
            <span className="d"><small>가입</small>{ago(p.signedAt)}</span>
            <span className="d"><small>마지막 접속</small>{ago(p.lastLoginAt)}</span>
            {onContact && <button type="button" className="ed-btn sm" onClick={() => onContact(p)}>연락 남기기</button>}
          </li>
        ))}
      </ul>
      {people.length > max && <p className="an-note">그 밖 {people.length - max}명 — 회원 탭에서 모두 보기</p>}
    </div>
  );
}

export const Pending = ({ children }: { children: ReactNode }) => <span className="an-pend-b">{children}</span>;
