"use client";

// 「보는 법」: 인사이트 네 탭(현황 · 흐름 · 고객 · 원본) 머리에 같은 단추 하나. 2026-12-21 대표 요청.
//   글 대신 그림: 위는 한 주에 어떤 순서로 보나(남색 지도), 아래는 고른 탭의 작은 화면 도식과 번호 셋.
import { useState } from "react";
import Link from "next/link";
import { Modal, Seg } from "@/components/common/ui";

export type HowTab = "now" | "flow" | "consult" | "platform";
type Key = [string, string];
const TABS: { k: HowTab; x: number; name: string; when: string; q: string; keys: [Key, Key, Key] }[] = [
  { k: "flow", x: 80, name: "흐름", when: "매주 월", q: "어디서 새나", keys: [
    ["가장 가는 곳", "4주 가입한 선생님이 멈춘 곳"], ["빨간 표시", "구간 탭에서 여기부터"], ["근거 · 명단", "계산식 · 검산 ✓ · 사람"]] },
  { k: "now", x: 250, name: "현황", when: "매일 아침", q: "오늘 무슨 일", keys: [
    ["노란 궤적", "방문 → 가입 → 수업 → 매출"], ["받은 시각", "「어제 하루」 새벽, 「N분 전」 오늘"], ["아래 세 칸", "누르면 고객 탭"]] },
  { k: "consult", x: 420, name: "고객", when: "매일", q: "누구에게 연락", keys: [
    ["위에서부터", "묶인 순서대로 연락"], ["연락 = 기록", "오늘 팀 미션이 같이 오름"], ["상담 기록", "문의 · 담당 · 진행 상태"]] },
  { k: "platform", x: 576, name: "원본", when: "궁금할 때", q: "숫자의 근거", keys: [
    ["표 여섯", "다른 탭 숫자의 원래 줄"], ["내부 계정", "직원 · 테스트는 모든 숫자에서 빠짐"], ["비용 · 매출 자세히", "가격표 · 고정비(관리자)"]] },
];

export function HowTo({ on }: { on: HowTab }) {
  const [open, setOpen] = useState(false);
  const [sel, setSel] = useState<HowTab>(on);
  const [face, setFace] = useState<"tab" | "mix">("tab");
  const T = TABS.find((t) => t.k === sel)!;
  const close = () => setOpen(false);
  return (
    <>
      <button type="button" className="ed-btn sm pu-help" onClick={() => { setSel(on); setFace("tab"); setOpen(true); }} aria-label="인사이트 보는 법">보는 법</button>
      {open && (
        <Modal onClose={close} label="인사이트 보는 법" width={700}>
          <div className="pf-key ht">
            <div className="ht-top">
              <h2>인사이트 보는 법</h2>
              <Seg value={face} onChange={setFace} options={[{ v: "tab", label: "탭마다" }, { v: "mix", label: "같이 보면" }]} />
            </div>
            {face === "tab" ? <>
              <Week sel={sel} onPick={setSel} />
              <div className="ht-tab">
                <Screen k={sel} />
                <ol className="ht-keys">
                  {T.keys.map(([b, s], i) => <li key={b}><i>{i + 1}</i><b>{b}</b><small>{s}</small></li>)}
                </ol>
                {T.k !== on && <Link href={`/v3/${T.k}`} className="ht-go" onClick={close}>{T.name} 열기 →</Link>}
              </div>
            </> : <Mix on={on} onGo={close} />}
          </div>
        </Modal>
      )}
    </>
  );
}

/* ── 같이 보면: 숫자 두 개를 겹쳐 읽는 법. 우리 플랫폼에 필요한 것만 다섯 줄.
   레드팀 검토(2026-12-21)로 뺀 것: 가입↑+첫 수업↓(누적 비율이라 가입이 늘면 저절로 내려감),
   수업↑+선생님 그대로(반 여럿인 선생님은 정상), 후보↑+매출 그대로(기간이 다르고 학교는 예산 뒤 구매),
   비용↑+수업↓(1회당 비용 정의상 당연) ── */
type Mv = "up" | "down" | "flat" | "has";
type Sig = { name: string; mv: Mv; warn?: boolean };
const MIX: { a: Sig; b: Sig; say: string; act: string; go: HowTab; href: string }[] = [
  { a: { name: "가입 → 이용권", mv: "down" }, b: { name: "받고 시작 안 함", mv: "up", warn: true },
    say: "받고도 「사용」을 안 누름", act: "무료권 시작 안 함 연락", go: "consult", href: "/v3/consult#act-unstarted" },
  { a: { name: "최근 7일 접속", mv: "flat" }, b: { name: "수업 연 선생님", mv: "down", warn: true },
    say: "들르기만 하고 수업은 안 엶", act: "회원 표 7일 접속", go: "platform", href: "/v3/platform" },
  { a: { name: "예산 시즌 학교", mv: "has" }, b: { name: "30일 수업", mv: "has" },
    say: "쓰는 학교, 내년 예산 기회", act: "사용 요약 붙여 견적 안내", go: "consult", href: "/v3/consult#act-budget" },
  { a: { name: "14일 안 연장 금액", mv: "up" }, b: { name: "그중 한 달째 미접속", mv: "has", warn: true },
    say: "연장보다 이탈이 먼저", act: "만료 임박 「그중 미접속」", go: "consult", href: "/v3/consult#act-expiring" },
  { a: { name: "수업 1회당 비용", mv: "up", warn: true }, b: { name: "주간 수업", mv: "flat" },
    say: "비용 자체가 늘었음", act: "비용 구조", go: "flow", href: "/v3/flow?s=money" },
];
const RULES: [string, string][] = [
  ["30명 미만", "명으로, 100명 미만은 명과 % 같이"],
  ["기간이 다른 숫자", "겹쳐 읽지 않기"],
  ["방학 · 시험 주간", "수업이 줄어도 보통, 11~1월은 예산 시즌"],
];
const NAME: Record<HowTab, string> = { now: "현황", flow: "흐름", consult: "고객", platform: "원본" };
const PATH: Record<Mv, string> = { up: "M2 13 L11 10 L19 7 L28 2", down: "M2 2 L11 6 L19 9 L28 13", flat: "M2 8 L11 7 L19 8 L28 7", has: "M4 8 L11 13 L26 2" };
const SAY: Record<Mv, string> = { up: "늘고", down: "줄고", flat: "그대로", has: "있음" };

function Spark({ s }: { s: Sig }) {
  return (
    <span className={`ht-sig${s.warn ? " warn" : ""}`}>
      <svg viewBox="0 0 30 15" aria-hidden><path d={PATH[s.mv]} /></svg>
      <b>{s.name}</b><small>{SAY[s.mv]}</small>
    </span>
  );
}

function Mix({ on, onGo }: { on: HowTab; onGo: () => void }) {
  return (
    <div className="ht-mix">
      <div className="ht-mix-h" aria-hidden><span>이 숫자가</span><span /><span>이 숫자와 함께</span><span /><span>이렇게 읽는다</span></div>
      <ol>
        {MIX.map((m) => (
          <li key={m.say}>
            <Spark s={m.a} /><i className="ht-plus" aria-hidden>+</i><Spark s={m.b} /><i className="ht-then" aria-hidden>=</i>
            <span className="ht-say2"><b>{m.say}</b>
              {m.go === on ? <small>{m.act}</small> : <Link href={m.href} onClick={onGo}>{m.act} · {NAME[m.go]} →</Link>}</span>
          </li>
        ))}
      </ol>
      <ul className="ht-rules">{RULES.map(([b, s]) => <li key={b}><b>{b}</b> {s}</li>)}</ul>
    </div>
  );
}

/** 한 주 지도: 월 흐름 → 매일 현황 → 고객(매일 반복) ┈ 이상하면 원본. 마디를 누르면 아래 도식이 바뀐다 */
function Week({ sel, onPick }: { sel: HowTab; onPick: (k: HowTab) => void }) {
  const Y = 70;
  return (
    <svg className="ht-sky" viewBox="0 0 640 150" role="group" aria-label="한 주에 보는 순서">
      <path className="ht-trail" d={`M80 ${Y} H420`} />
      <path className="ht-trail dash" d={`M420 ${Y} H576`} />
      {[165, 335, 498].map((x) => <path key={x} className="ht-chev" d={`M${x - 4} ${Y - 5} l6 5 l-6 5`} />)}
      <path className="ht-loop" d={`M408 ${Y - 20} C384 26, 286 26, 262 ${Y - 20}`} />
      <path className="ht-chev y" d={`M262 ${Y - 30} l0 10 l9 -3`} />
      <text className="ht-say y" x={335} y={17}>매일 반복</text>
      <text className="ht-say" x={498} y={Y - 12}>숫자가 이상하면</text>
      {TABS.map((t, i) => {
        const on = t.k === sel;
        return (
          <g key={t.k} className={`ht-node${on ? " on" : ""}`} role="button" tabIndex={0} aria-pressed={on} aria-label={`${t.name}, ${t.when}, ${t.q}`}
            onClick={() => onPick(t.k)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onPick(t.k); } }}>
            <rect x={t.x - 62} y={Y - 30} width={124} height={108} rx={10} className="ht-hit" />
            {on && <circle cx={t.x} cy={Y} r={27} className="ht-glow" />}
            <circle cx={t.x} cy={Y} r={18} className="ht-dot" />
            <text x={t.x} y={Y + 5} className="ht-n">{i + 1}</text>
            <text x={t.x} y={Y + 44} className="ht-name">{t.name}</text>
            <text x={t.x} y={Y + 64} className="ht-when">{t.when} · {t.q}</text>
          </g>
        );
      })}
    </svg>
  );
}

const Mk = ({ n, x, y }: { n: number; x: number; y: number }) => (
  <g className="hs-m"><circle cx={x} cy={y} r={11} /><text x={x} y={y + 4}>{n}</text></g>
);
const Bar = ({ x, y, w }: { x: number; y: number; w: number }) => <rect x={x} y={y} width={w} height={7} rx={3.5} className="hs-bar" />;

/** 고른 탭의 작은 화면 도식. 실제 화면의 자리만 그리고, 번호 1 · 2 · 3 이 아래 설명과 짝 */
function Screen({ k }: { k: HowTab }) {
  return (
    <svg className="ht-screen" viewBox="-12 -6 664 222" role="img" aria-label={`${TABS.find((t) => t.k === k)!.name} 화면 도식`}>
      {k === "now" && <>
        <rect x={0} y={0} width={640} height={120} rx={10} className="hs-navy" />
        <line x1={60} y1={64} x2={580} y2={64} className="hs-trail" />
        {["방문", "가입", "수업", "매출"].map((s, i) => {
          const x = 60 + i * 173.3;
          return <g key={s}>
            <text x={x} y={46} className="hs-wl">{s}</text>
            <circle cx={x} cy={64} r={6} className={i === 3 ? "hs-gold" : "hs-node"} />
            {i < 3
              ? [10, 16, 8, 20, 13].map((h, j) => <rect key={j} x={x - 22 + j * 10} y={106 - h} width={6} height={h} rx={2} className="hs-wbar" />)
              : <path d={`M${x - 26} 104 L${x - 10} 100 L${x + 4} 92 L${x + 22} 84`} className="hs-cum" />}
          </g>;
        })}
        <rect x={496} y={10} width={132} height={20} rx={10} className="hs-tag" />
        <text x={562} y={24} className="hs-wl">10분 전 받음</text>
        {["오늘 가입", "수업 중", "전환 후보"].map((s, c) => <g key={s}>
          <text x={c * 220} y={148} className="hs-h" textAnchor="start">{s}</text>
          <line x1={c * 220} y1={156} x2={c * 220 + 196} y2={156} className="hs-ln" />
          {[150, 120, 90].map((w, r) => <Bar key={r} x={c * 220} y={166 + r * 14} w={w} />)}
        </g>)}
        <Mk n={1} x={146} y={30} /><Mk n={2} x={480} y={20} /><Mk n={3} x={84} y={144} />
      </>}

      {k === "flow" && <>
        {[[70, 240, 14], [240, 410, 9], [410, 580, 2.5]].map(([a, b, w], i) => (
          <line key={i} x1={a} y1={44} x2={b} y2={44} strokeWidth={w} className={i === 2 ? "hs-leak" : "hs-spine"} />
        ))}
        {["가입", "통과", "수업", "결제"].map((s, i) => <g key={s}>
          <circle cx={70 + i * 170} cy={44} r={7} className="hs-node ink" />
          <text x={70 + i * 170} y={74} className="hs-c">{s}</text>
        </g>)}
        <text x={495} y={30} className="hs-c red">새는 곳</text>
        {["유입", "수업", "콘텐츠", "비용·매출"].map((s, i) => (
          <text key={s} x={20 + i * 90} y={110} className={`hs-h${i === 1 ? "" : " off"}`} textAnchor="start">{s}</text>
        ))}
        <line x1={110} y1={118} x2={138} y2={118} className="hs-ink2" />
        <line x1={0} y1={119} x2={640} y2={119} className="hs-ln" />
        <rect x={20} y={130} width={96} height={20} rx={10} className="hs-red" />
        <text x={68} y={144} className="hs-c red">가장 많이 멈춤</text>
        <Bar x={130} y={137} w={220} />
        <text x={20} y={176} className="hs-h" textAnchor="start">근거 · 명단 ✓</text>
        {[0, 1].map((r) => <g key={r}><circle cx={126} cy={172 + r * 18} r={5} className="hs-dot" /><Bar x={138} y={168 + r * 18} w={160 - r * 40} /></g>)}
        <Mk n={1} x={495} y={66} /><Mk n={2} x={366} y={140} /><Mk n={3} x={330} y={172} />
      </>}

      {k === "consult" && <>
        {["새로 가입", "시작 안 함", "만료 임박", "유료 미접속"].map((s, g) => {
          const y = 30 + g * 46;
          return <g key={s}>
            <text x={28} y={y + 4} className="hs-h" textAnchor="start">{s}</text>
            <circle cx={130} cy={y} r={5} className="hs-dot" /><Bar x={142} y={y - 3.5} w={150 - g * 20} />
            <rect x={330} y={y - 10} width={64} height={20} rx={10} className={g === 0 ? "hs-pill on" : "hs-pill"} />
            <text x={362} y={y + 4} className={g === 0 ? "hs-c inv" : "hs-c"}>연락</text>
            {g < 3 && <line x1={28} y1={y + 23} x2={400} y2={y + 23} className="hs-ln" />}
          </g>;
        })}
        <path d="M398 26 C420 26, 430 40, 456 40" className="hs-link" />
        <text x={460} y={24} className="hs-h" textAnchor="start">오늘 팀 미션</text>
        <rect x={460} y={34} width={170} height={10} rx={5} className="hs-track" />
        <rect x={460} y={34} width={110} height={10} rx={5} className="hs-gold" />
        <text x={630} y={64} className="hs-c gold" textAnchor="end">+1</text>
        <line x1={460} y1={84} x2={630} y2={84} className="hs-ln" />
        <text x={460} y={108} className="hs-h" textAnchor="start">상담 기록</text>
        {[0, 1, 2, 3].map((r) => <g key={r}><circle cx={466} cy={128 + r * 18} r={4} className={r === 0 ? "hs-gold" : "hs-dot"} /><Bar x={478} y={124.5 + r * 18} w={130 - r * 18} /></g>)}
        <Mk n={1} x={12} y={30} /><Mk n={2} x={430} y={62} /><Mk n={3} x={548} y={104} />
      </>}

      {k === "platform" && <>
        {["회원", "이용권", "클래스", "날짜별", "방문", "비용"].map((s, i) => (
          <text key={s} x={20 + i * 74} y={22} className={`hs-h${i === 0 ? "" : " off"}`} textAnchor="start">{s}</text>
        ))}
        <line x1={20} y1={31} x2={46} y2={31} className="hs-ink2" />
        <line x1={0} y1={32} x2={640} y2={32} className="hs-ln" />
        <rect x={0} y={42} width={640} height={20} rx={4} className="hs-head" />
        {[0, 1, 2, 3, 4].map((r) => {
          const y = 76 + r * 20, inner = r === 2;
          return <g key={r} className={inner ? "hs-out" : undefined}>
            <circle cx={18} cy={y} r={5} className="hs-dot" />
            <Bar x={32} y={y - 3.5} w={120} /><Bar x={200} y={y - 3.5} w={80} /><Bar x={330} y={y - 3.5} w={60} />
            {inner && <><line x1={10} y1={y} x2={400} y2={y} className="hs-strike" />
              <rect x={420} y={y - 9} width={44} height={18} rx={9} className="hs-pill" /><text x={442} y={y + 4} className="hs-c">내부</text></>}
          </g>;
        })}
        <line x1={0} y1={172} x2={640} y2={172} className="hs-ln" />
        <text x={20} y={196} className="hs-c acc" textAnchor="start">비용 · 매출 자세히 ▾</text>
        <text x={168} y={196} className="hs-c" textAnchor="start">가격표 · 고정비</text>
        <Mk n={1} x={470} y={18} /><Mk n={2} x={482} y={116} /><Mk n={3} x={270} y={192} />
      </>}
    </svg>
  );
}
