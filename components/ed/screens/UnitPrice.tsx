"use client";

// 회원 단가 · 가격 분석 (인사이트 › 분석 › 비용 · 매출 화면 아래, 2026-12-17 합침. 옛 /v3/unit 은 그리로 보낸다) — 회원 1명이 한 달에 쓰게 하는 비용 · 트래픽 · 콘텐츠 소비, 가입 유형별 차이,
// 지금 가격의 마진 · 손익분기, 「회원이 이만큼이면?」 시나리오. 계산: lib/platform-calc.ts + lib/platform-unit.ts
import { useCallback, useEffect, useMemo, useState } from "react";
import { compute, type CalcInput, type CostData, type Settings, type WebProj } from "@/lib/platform-calc";
import { computeUnit, costAt, scenario } from "@/lib/platform-unit";
import type { PfClass, PfDay, PfInternal, PfKit, PfPass, PfUser } from "@/lib/platform-words";
import { pfGet } from "../pf-cache";
import { Glossary } from "../platform-help";
import { Bars, Chart, Gauge, Num, Split, Term, toneOf } from "../charts";

interface Raw {
  latest: { takenAt: string; extra: { quality?: { openSessions: number; longSessions: number; medianMinutes: number | null } } } | null;
  users: PfUser[]; passes: PfPass[]; classes: PfClass[]; kits: PfKit[]; daily: PfDay[]; dailyCustomer?: PfDay[]; activityOk?: boolean;
  prevScore: { c: Record<number, number>; u: Record<number, number> }; internal: PfInternal;
}
interface Ins { settings: Settings; cost: { configured: boolean } & CostData; admin: boolean }

const won = (v: number) => `${Math.round(v).toLocaleString("ko-KR")}원`;
const wonS = (v: number) => (Math.abs(v) >= 10_000 ? `${(v / 10_000).toFixed(Math.abs(v) >= 1_000_000 ? 0 : 1)}만원` : won(v));
const pct = (v: number) => `${Math.round(v * 100)}%`;

export default function UnitPrice({ embedded = false }: { embedded?: boolean }) {
  // 비용 · 매출 화면 안에 들어갈 때는 쪽 틀 대신 한 구역이 된다
  // 함수로 부른다(컴포넌트로 만들면 그릴 때마다 안쪽이 새로 붙어 입력 칸이 초점을 잃는다)
  const wrap = (children: React.ReactNode) => embedded
    ? <section id="price" className="un-embed pf in lin" aria-label="가격 분석">{children}</section>
    : <div className="ed-page pf in lin">{children}</div>;
  const H = embedded ? "h2" : "h1";
  const [raw, setRaw] = useState<Raw | null>(null);
  const [ins, setIns] = useState<Ins | null>(null);
  const [web, setWeb] = useState<WebProj[]>([]);
  const [err, setErr] = useState("");
  const load = useCallback(async () => {
    try {
      const [r, i] = await Promise.all([pfGet<Raw>("/api/ed/platform"), pfGet<Ins>("/api/ed/platform/insights")]);
      setRaw(r); setIns(i); setErr("");
      pfGet<{ configured: boolean; projects?: WebProj[] }>("/api/ed/platform/web").then((w) => setWeb(w.projects ?? [])).catch(() => setWeb([]));
    } catch (e) { setErr(e instanceof Error ? e.message : "불러오지 못했습니다"); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const input = useMemo<CalcInput | null>(() => (raw?.latest && ins ? {
    now: Date.parse(raw.latest.takenAt), users: raw.users, passes: raw.passes, classes: raw.classes, kits: raw.kits, daily: raw.dailyCustomer ?? raw.daily,
    internal: raw.internal, prevUserScore: raw.prevScore.u, quality: raw.latest.extra.quality,
    cost: ins.cost.configured ? ins.cost : null, web, settings: ins.settings,
  } : null), [raw, ins, web]);
  const C = useMemo(() => (input ? compute(input) : null), [input]);
  const U = useMemo(() => (input && C ? computeUnit(input, C, web) : null), [input, C, web]);

  // 시나리오 입력
  const [act, setAct] = useState<number | null>(null);
  const [paid, setPaid] = useState(10);
  const [plan, setPlan] = useState(0);

  if (err) return wrap(<><H className="ed-h1">가격 분석</H><div className="ed-err">{err}</div></>);
  if (!raw || !ins) return wrap(<><H className="ed-h1">가격 분석</H><div className="ed-empty">계산하는 중</div></>);
  if (!C || !U) return (
    wrap(<><H className="ed-h1">가격 분석</H>
      <div className="pf-empty"><b>플랫폼 데이터가 아직 없습니다.</b><p>「플랫폼 데이터」에 데이터가 들어오면 계산합니다.</p></div></>)
  );
  const M = U.perMember;
  const T = C.targets;
  const pr = U.pricing;
  const nowActive = U.active;
  const A = act ?? nowActive;
  const chosen = pr[plan] ?? pr[0];
  const sc = chosen ? scenario(U, A, paid / 100, chosen.monthly) : null;
  const beActive = chosen ? (() => { for (let n = 1; n <= 100_000; n = Math.ceil(n * 1.05)) if (scenario(U, n, paid / 100, chosen.monthly).profit >= 0) return n; return null; })() : null;
  const steps = [0.25, 0.5, 1, 2, 4, 8, 16].map((k) => Math.max(1, Math.round(Math.max(A, 10) * k)));
  const one = (m: number) => pr.filter((r) => r.capacity === 1).find((r) => r.months === m);

  return wrap(
    <>
      <div className="pf-head">
        <H className="ed-h1">가격 분석</H>
        <span className="pf-when" title="30일 안에 들어온 회원 · 내부 계정 제외">활성 회원 {nowActive}명 · 한 달</span>
        <em className="cx-chip mid pu-adm">관리자용</em>
        <span className="pf-sp" />
        <Glossary />
      </div>
      {!pr.length && <div className="pf-stale" title="「비용 · 매출 분석 → 설정」에서 요청서 엑셀을 올려 주세요">가격표가 없어 비어 있습니다</div>}

      <div className="in-gauges">
        {[1, 6, 12].map((m) => { const r = one(m); const ratio = r && r.net > 0 ? M.total / r.net : null; return (
          <Gauge key={m} label={`${m}개월권 · 1명 원가율`} value={ratio === null ? null : Math.min(1, ratio / 1.5)} display={ratio === null ? "—" : pct(ratio)}
                 sub={r ? `회원 1명 비용 ${won(M.total)} ÷ 월 환산 ${won(r.net)}` : "가격표에 없음"}
                 tone={toneOf(ratio, T.costRatio[0], T.costRatio[1])} marks={[{ at: T.costRatio[0] / 1.5, label: "목표" }]} />
        ); })}
        <Gauge label="고정비 비중" value={M.total ? M.fixed / M.total : null} display={M.total ? pct(M.fixed / M.total) : "—"}
               sub="높을수록 회원이 늘면 1명당 비용이 빨리 내려감" tone="none" />
      </div>

      <div className="in-kpis">
        <div className="in-kpi"><span><Term term="회원 1명당 월 비용" plain="한 달 서버 · 운영비를 30일 안에 들어온 회원 수로 나눈 값" src="계산" /></span><b><Num v={won(M.total)} /></b><small title={`고정 ${won(M.fixed)} + 변동 ${won(M.variable)}`}>변동 {won(M.variable)}</small></div>
        <div className="in-kpi"><span><Term term="1명당 페이지뷰" plain="플랫폼 화면(Vercel) 30일 페이지뷰 ÷ 활성 회원" src="Vercel" /></span><b><Num v={M.pageviews.toFixed(1)} /></b><small>방문 {M.visits.toFixed(1)}회</small></div>
        <div className="in-kpi"><span><Term term="1명당 수업" plain="최근 30일 수업 수 ÷ 활성 회원" src="AWS DB" /></span><b><Num v={`${M.sessions.toFixed(1)}회`} /></b><small>수업 1회당 {won(M.perSession)}</small></div>
        <div className="in-kpi"><span><Term term="수업한 교사 1명당 시간" plain="최근 30일 수업 시간(한 수업 3시간까지) ÷ 수업을 연 회원" src="AWS DB" /></span><b><Num v={`${Math.round(M.lessonMinPerTeacher)}분`} /></b><small>30일</small></div>
        <div className="in-kpi"><span><Term term="1명당 콘텐츠 원가" plain="키트별 원가(연결된 프로젝트 비용 + 수업 수 비율로 나눈 공통비) 합 ÷ 활성 회원" src="계산" /></span><b><Num v={won(M.contentCost)} /></b><small>콘텐츠 원가 기준</small></div>
        <div className="in-kpi"><span><Term term="나가는 데이터 1명당" plain="서버가 밖으로 보낸 양(EC2) ÷ 활성 회원 — 수집 2차에서 들어옵니다" src="수집 2차" /></span><b>—</b><small>수집 2차 후 표시</small></div>
      </div>

      <div className="pf-grid">
        <section className="pf-card">
          <h2>회원 1명 비용은 무엇으로 되어 있나 <small>한 달</small></h2>
          <Split fmt={won} parts={[{ label: "고정비 몫", value: M.fixed, color: 1 }, { label: "변동비", value: M.variable, color: 2 }]} />
          <div className="in-gap" />
          <Bars fmt={won} share={false} rows={C.cost.parts.slice(0, 8).map((p) => ({ label: p.label.replace(/^Vercel · /, "Vercel ").replace(/^AWS · (AWS )?/, "AWS "), value: p.krw / Math.max(1, nowActive) }))} />
        </section>
        <section className="pf-card">
          <h2 title="비용은 로그인 · 수업 비중을 반씩 섞어 나눔">가입 유형별 <small>비용 나눔</small></h2>
          <div className="pf-table">
            <div className="pf-tr hd seg"><span>유형</span><span>회원</span><span>활성</span><span>1명당 수업</span><span>월 비용</span><span>활성 1명당</span></div>
            {U.segments.map((g) => (
              <div key={g.type} className="pf-tr seg"><span className="nm">{g.label}</span><span className="num">{g.members}</span><span className="num" title={g.members < 30 ? `${g.members}명 중 ${g.active}명 · 30명 미만이라 건수로` : undefined}>{g.members < 30 ? `${g.active}명` : pct(g.activeRate)}</span>
                <span className="num">{g.sessionsPerActive.toFixed(1)}</span><span className="num">{wonS(g.cost)}</span><span className="num"><b>{g.active ? won(g.perActive) : "—"}</b></span></div>
            ))}
          </div>
        </section>

        <section className="pf-card wide">
          <h2 title={`수수료 ${pct(C.revenue.feeRate)} 반영 · 회원 1명 비용 ${won(M.total)} (변동 ${won(M.variable)})`}>가격 적정성 <small>목표 마진 {pct(U.targetMargin)}</small></h2>
          <div className="pf-table scroll">
            <div className="pf-tr hd pz">
              <span>상품</span><span>판매가</span><span>월 환산</span><span>학생 1명 · 월</span>
              <span><Term term="공헌이익" plain="월 환산 가격(수수료 뺀) − 회원 1명 변동비. 이 이용권 하나가 고정비를 메우는 몫" src="계산" /></span>
              <span><Term term="마진" plain="(월 환산 − 회원 1명 전체 비용) ÷ 월 환산" src="계산" /></span>
              <span><Term term="손익분기" plain="고정비 ÷ 공헌이익 — 이 이용권만 판다면 몇 건이 있어야 비용을 메우나" src="계산" /></span>
              <span><Term term="최소 가격" plain="목표 마진을 지키는 가장 낮은 판매가 (회원 1명이 이용권 1건이라고 볼 때)" src="계산" /></span>
            </div>
            {pr.map((r) => { const tone = toneOf(r.margin, U.targetMargin, 0); return (
              <div key={r.name} className="pf-tr pz">
                <span className="nm">{r.name}</span><span className="num">{won(r.price)}</span><span className="num">{won(r.monthly)}</span><span className="num">{won(r.perStudent)}</span>
                <span className="num">{won(r.contribution)}</span>
                <span className="num"><em className={`cx-chip ${tone}`}>{pct(r.margin)}</em></span>
                <span className="num">{r.breakEven === null ? "—" : `${r.breakEven.toLocaleString()}건`}</span>
                <span className={`num${r.price < r.minPrice ? " low" : ""}`}>{won(r.minPrice)}</span>
              </div>
            ); })}
          </div>
          <p className="pf-note" title="학생 수가 많은 이용권은 「회원 1명 = 이용권 1건」으로 보므로 마진이 크게 나옵니다. 학생 참여 비용이 수집 2차로 들어오면 다시 계산합니다">학생 많은 이용권은 마진이 크게 나옴</p>
        </section>

        {chosen && sc && (
          <section className="pf-card wide">
            <h2 title={`조절하면 바로 다시 계산 · 가정: 변동비는 활성 회원 수에 비례, 활성 ${U.cap.activeLimit.toLocaleString()}명마다 서버 증설 월 $${U.cap.stepUSD}(설정에서 바꿈). 실제 서버 지표(CPU · 메모리)가 수집 2차로 들어오면 증설 시점을 실측으로 바꿉니다.`}>회원이 이만큼이면?</h2>
            <div className="in-sim">
              <label><span>활성 회원 <b>{A.toLocaleString()}명</b></span>
                <input type="range" min={1} max={Math.max(2000, nowActive * 20)} value={A} onChange={(e) => setAct(Number(e.target.value))} aria-label="활성 회원 수" /></label>
              <label><span>유료 비율 <b>{paid}%</b></span>
                <input type="range" min={0} max={100} value={paid} onChange={(e) => setPaid(Number(e.target.value))} aria-label="유료 비율" /></label>
              <label><span>대표 이용권</span>
                <select className="ed-input" value={plan} onChange={(e) => setPlan(Number(e.target.value))}>
                  {pr.map((r, i) => <option key={r.name} value={i}>{r.name} (월 {won(r.monthly)})</option>)}
                </select></label>
              <button type="button" className="ed-btn sm" onClick={() => { setAct(null); setPaid(Math.round((C.paidUsers / Math.max(1, C.people)) * 100)); }}>지금 값으로</button>
            </div>
            <div className="in-kpis three">
              <div className="in-kpi" title={`${Math.round(A * paid / 100)}명 × ${won(chosen.monthly)} − 수수료`}><span>한 달 매출</span><b><Num v={won(sc.revenue)} /></b></div>
              <div className="in-kpi" title={`고정 ${wonS(U.base.fixed)} + 변동 · 증설`}><span>한 달 비용</span><b><Num v={won(sc.cost)} /></b></div>
              <div className={`in-kpi ${sc.profit >= 0 ? "good" : "bad"}`}><span>손익</span><b>{sc.profit >= 0 ? "+" : "−"}<Num v={won(Math.abs(sc.profit))} /></b><small>{beActive ? `분기점 ${beActive.toLocaleString()}명` : "분기점 없음"}</small></div>
            </div>
            <Chart ariaLabel="활성 회원 수에 따른 매출과 비용" fmt={wonS}
                   labels={steps.map((n) => `${n.toLocaleString()}명`)}
                   series={[
                     { name: "매출", values: steps.map((n) => scenario(U, n, paid / 100, chosen.monthly).revenue), area: true },
                     { name: "비용", values: steps.map((n) => costAt(n, U.base, U.cap)), color: 2 },
                   ]} height={200} />
          </section>
        )}
      </div>
    </>
  );
}
