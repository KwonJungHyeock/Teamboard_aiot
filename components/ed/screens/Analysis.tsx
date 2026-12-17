"use client";

// 인사이트 분석 (/v3/an/in · run · content · money) — 유입 → 수업 → 콘텐츠 → 비용·매출.
//   맨 위 흐름 띠에서 네 구간을 한눈에, 아래는 고른 구간 하나만: 결론 한 문장 → 숫자 → 그림.
//   계산은 lib/platform-analysis.ts, 그리기 조각은 components/ed/an-kit.tsx.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { AnHead, Breakdown, MetricCards, Pending, PeopleList, StageStrip, StepFunnel, type StageKey } from "../an-kit";
import { Bars, Chart, Split } from "../charts";
import { KitChart } from "../kit-chart";
import { api } from "../ui";
import UnitPrice from "./UnitPrice";
import { compute, type CostData, type Settings } from "@/lib/platform-calc";
import { shortKit } from "@/lib/platform-map";
import { analysisModel, delta, type Analysis, type WebIn } from "@/lib/platform-analysis";
import type { RunKey } from "@/lib/platform-run";
import type { PfActivity, PfClass, PfDay, PfInternal, PfKit, PfPass, PfUser } from "@/lib/platform-words";
import type { WebView } from "@/lib/vercel-web";
import { V3_BASE } from "@/lib/v3/routes";

export interface AnRaw {
  latest: { takenAt: string } | null;
  users: PfUser[]; passes: PfPass[]; classes: PfClass[]; kits: PfKit[]; daily: PfDay[]; dailyCustomer?: PfDay[];
  activity?: PfActivity[] | null; internal: PfInternal; regions?: Record<string, string>;
}
export interface AnIns { settings: Settings; cost: { configured: boolean } & CostData }
const won = (v: number) => `${Math.round(v).toLocaleString("ko-KR")}`;

export default function AnalysisScreen({ stage }: { stage: StageKey }) {
  const [raw, setRaw] = useState<AnRaw | null>(null);
  const [ins, setIns] = useState<AnIns | null>(null);
  const [web, setWeb] = useState<WebIn | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    Promise.all([api<AnRaw>("/api/ed/platform"), api<AnIns>("/api/ed/platform/insights")])
      .then(([r, i]) => { setRaw(r); setIns(i); }).catch((e) => setErr(e instanceof Error ? e.message : "불러오지 못했습니다"));
    api<WebView>("/api/ed/platform/web").then((w) => {
      const f = w.configured ? w.projects.find((p) => p.name === "eduino-aiot-frontend") : undefined;
      setWeb(f ? { v7: f.v7?.visitors ?? null, p7: f.p7?.visitors ?? null, refs: f.refs ?? [] } : null);
    }).catch(() => setWeb(null));
  }, []);
  if (err) return <div className="ed-page pf in lin"><h1 className="ed-h1">인사이트 분석</h1><div className="ed-err">{err}</div></div>;
  if (!raw || !ins) return <div className="ed-page pf in lin"><h1 className="ed-h1">인사이트 분석</h1><div className="ed-empty">불러오는 중</div></div>;
  if (!raw.latest) return <div className="ed-page pf in lin"><h1 className="ed-h1">인사이트 분석</h1><div className="ed-empty">수집기 숫자가 아직 없어요</div></div>;
  return <AnalysisView stage={stage} raw={raw} ins={ins} web={web} />;
}

export function AnalysisView({ stage, raw, ins, web }: { stage: StageKey; raw: AnRaw; ins: AnIns; web: WebIn | null }) {
  const router = useRouter();
  const [sel, setSel] = useState<RunKey | null>(null);
  const [fKit, setFKit] = useState<number | null>(null);
  const now = Date.parse(raw.latest!.takenAt);
  const A: Analysis = useMemo(() => {
    const daily = raw.dailyCustomer ?? raw.daily;
    const C = compute({ now, users: raw.users, passes: raw.passes, classes: raw.classes, kits: raw.kits, daily, internal: raw.internal, prevUserScore: {}, cost: ins.cost.configured ? ins.cost : null, web: [], settings: ins.settings });
    return analysisModel({ now, users: raw.users, passes: raw.passes, classes: raw.classes, kits: raw.kits, daily, internal: raw.internal, activity: raw.activity, C, web, overrides: raw.regions });
  }, [raw, ins, web, now]);
  const R = A.run.model, S = (k: RunKey) => R.steps.find((s) => s.key === k)!;
  const go = (k: StageKey) => router.push(`${V3_BASE}/an/${k}`);

  const worst = R.worst, wi = worst ? R.steps.findIndex((s) => s.key === worst) : -1;
  const wPrev = wi > 0 ? [...R.steps.slice(0, wi)].reverse().find((s) => s.n !== null) ?? null : null;
  const lost = worst && wPrev ? (wPrev.n ?? 0) - (S(worst).n ?? 0) : 0;
  const strip = {
    in: { value: String(A.in.signups7), unit: "명", what: "7일 가입", delta: delta(A.in.signups7, A.in.signupsPrev) },
    run: { value: String(A.run.week), unit: "명", what: "이번 주 수업", delta: delta(A.run.week, A.run.weekPrev), alert: worst ? "끊김" : undefined },
    content: { value: String(A.content.pc), unit: "%", what: "챕터 완료" },
    money: { value: A.money.perNow ? won(A.money.perNow) : "–", unit: "원", what: "수업 1회당", delta: A.money.perNow && A.money.perPrev ? delta(A.money.perNow, A.money.perPrev, "원", "down") : undefined },
  };
  const cd = A.in.conv !== null && A.in.convPrev !== null ? A.in.conv - A.in.convPrev : 0;
  const convDelta = Math.abs(cd) >= 0.1 ? { text: `${cd > 0 ? "▲" : "▼"}${Math.abs(cd).toFixed(1)}%p`, tone: cd > 0 ? "good" as const : "bad" as const } : undefined;
  const rate = (a: number | null, b: number | null) => (a !== null && b ? Math.round((a / b) * 100) : null);

  return (
    <div className="ed-page pf in lin an-page">
      <h1 className="ed-h1">인사이트 분석</h1>
      <StageStrip current={stage} values={strip} onGo={go} />

      {stage === "run" && <>
        <AnHead stage="run" verdict={worst && wPrev
          ? { tone: "bad", text: <><b>{wPrev.label} → {S(worst).label}</b>에서 가장 많이 멈춤</>, act: <button type="button" className="ed-btn sm" onClick={() => setSel(worst)}>{lost}명 보기</button> }
          : { tone: "good", text: <>크게 멈추는 단계 없음</> }} />
        <MetricCards items={[
          { label: "이번 주 수업한 선생님", value: String(A.run.week), unit: "명", base: `지난주 ${A.run.weekPrev}명`, delta: delta(A.run.week, A.run.weekPrev), hero: true },
          { label: "가입 → 첫 수업", value: String(rate(S("session").n, S("signup").n) ?? "–"), unit: "%", base: `${S("signup").n}명 중 ${S("session").n}명` },
          { label: "첫 수업 → 다시 수업", value: String(rate(S("repeat").n, S("session").n) ?? "–"), unit: "%", base: `${S("session").n}명 중 ${S("repeat").n}명` },
          { label: "학생 들어온 수업", value: "", pending: "2차 수집" },
        ]} />
        <div className="lw-grid">
          <section className="lw w12" aria-label="수업 실행 단계">
            <h2>가입 → 꾸준한 수업</h2>
            <StepFunnel steps={R.steps} worst={worst} selected={sel} onSelect={setSel} />
            {sel && R.stopped[sel] && <PeopleList title={`「${S(sel).label}」 전에 멈춤`} people={R.stopped[sel]!} now={now} />}
          </section>
          {A.run.cohorts.length > 1 && (
            <section className="lw w12" aria-label="가입 달별">
              <h2>가입한 달별 <small>단계까지 온 비율</small></h2>
              <Breakdown cols={A.run.live.map((s) => ({ key: s.key, label: `${s.no} ${s.label}` }))} rows={A.run.cohorts} worst={worst} />
            </section>
          )}
        </div>
      </>}

      {stage === "content" && <>
        <AnHead stage="content" verdict={A.content.idle
          ? { tone: "mid", text: <><b title={A.content.idle.name}>{shortKit(A.content.idle.name)}</b> 덜 쓰임 · 이용권 {A.content.idle.holders}명, 이번 주 {A.content.idle.s7}회</> }
          : A.content.hot ? { tone: "good", text: <><b title={A.content.hot.name}>{shortKit(A.content.hot.name)}</b> 가장 활발 · 평소의 {A.content.hot.index}%</> }
          : { tone: "none", text: <>아직 수업이 적어 비교가 어려움</> }} />
        <MetricCards items={[
          { label: "챕터 끝낸 비율", value: String(A.content.pc), unit: "%", base: `고른 ${A.content.chSel}개 중 ${A.content.chDone}개`, hero: true },
          { label: "이번 주 쓰인 제품", value: String(A.content.used7), unit: `/ ${A.content.kitsAll}` },
          ...(A.content.hot ? [{ label: "가장 활발", value: String(A.content.hot.index), unit: `% · ${shortKit(A.content.hot.name)}` }] : []),
          { label: "많이 멈추는 챕터", value: "", pending: "2차 수집" },
        ]} />
        <div className="lw-grid">
          <section className="lw w7" aria-label="제품별 수업"><h2>제품별 수업</h2><KitChart kits={A.content.map.kits} focus={fKit} onFocus={setFKit} onHover={() => {}} /></section>
          <section className="lw w5" aria-label="제품별 챕터 진도"><h2>제품별 챕터 진도</h2>
            {A.content.prog.length ? <Bars share={false} fmt={(v) => `${v}%`} rows={A.content.prog.map((p) => ({ label: shortKit(p.name), value: p.pc, note: `${p.done}/${p.sel}개`, tone: p.pc < 25 ? "mid" as const : undefined }))} />
              : <p className="an-note">챕터를 고른 수업이 아직 없어요</p>}
          </section>
          <section className="lw w12" aria-label="챕터별 남는 비율"><h2 className="an-row-ttl">챕터별 남는 비율 <Pending>2차 수집</Pending></h2></section>
        </div>
      </>}

      {stage === "money" && <>
        <AnHead stage="money" verdict={{
          tone: A.money.ratio === null ? "mid" : A.money.ratio > 1 ? "bad" : "good",
          text: A.money.perNow ? <>수업 1회당 비용 <b>{won(A.money.perNow)}원</b>{A.money.perSessWeeks[0] ? <> · 8주 전 {won(A.money.perSessWeeks[0])}원</> : null}</> : <>이번 주 수업이 없어 1회당 비용을 못 냄</>,
          act: <span className="an-links"><Link href={`${V3_BASE}/insights`} className="ed-btn sm">비용 자세히</Link><a href="#price" className="ed-btn sm">가격 분석</a></span>,
        }} />
        <MetricCards items={[
          { label: "수업 1회당 비용", value: A.money.perNow ? won(A.money.perNow) : "–", unit: "원", base: `이번 주 ${A.money.sessWeeks[7]}회`, delta: strip.money.delta, hero: true },
          { label: "한 달 운영비", value: won(A.money.month), unit: "원" },
          { label: "최근 30일 매출", value: won(A.money.r30), unit: "원", base: `판매 ${A.money.sales30}건`, delta: A.money.ratio !== null ? { text: `원가율 ${Math.round(A.money.ratio * 100)}%`, tone: A.money.ratio > 1 ? "bad" : "good" } : undefined },
          { label: "학생 1시간당 비용", value: "", pending: "2차 수집" },
        ]} />
        <div className="lw-grid">
          <section className="lw w6" aria-label="주별 수업 1회당 비용"><h2 title="주 비용 = 한 달 운영비 ÷ 30 × 7">주별 수업 1회당 비용 <small>원</small></h2>
            <Chart kind="bar" labels={A.weeks} series={[{ name: "수업 1회당 비용", values: A.money.perSessWeeks }]} fmt={(v) => won(v)} ariaLabel="주별 수업 1회당 비용" /></section>
          <section className="lw w6" aria-label="주별 수업 수"><h2>주별 수업 수 <small>회</small></h2>
            <Chart kind="line" labels={A.weeks} series={[{ name: "수업", values: A.money.sessWeeks, area: true }]} ariaLabel="주별 수업 수" /></section>
          {A.money.contents.length > 0 && (
            <section className="lw w7" aria-label="제품별 한 달 원가"><h2>제품별 한 달 원가</h2>
              <Bars fmt={(v) => `${won(v)}원`} rows={A.money.contents.slice(0, 7).map((c) => ({ label: shortKit(c.name), value: c.total, note: c.perSession ? `1회당 ${won(c.perSession)}원` : undefined }))} /></section>
          )}
          <section className={`lw ${A.money.contents.length ? "w5" : "w12"}`} aria-label="비용 구조"><h2>비용 구조</h2>
            <Split fmt={(v) => `${won(v)}원`} parts={[{ label: "고정", value: A.money.fixed, color: 1 }, { label: "변동", value: A.money.variable, color: 2 }]} />
            <h2 className="an-row-ttl an-gap">서버 전송량 <Pending>2차 수집</Pending></h2></section>
        </div>
        <UnitPrice embedded />
      </>}

      {stage === "in" && <>
        <AnHead stage="in" verdict={{
          tone: A.in.signups7 >= A.in.signupsPrev ? "good" : "mid",
          text: <>새 선생님 <b>{A.in.signups7}명</b>{A.in.refs[0] ? <> · 가장 많이 {A.in.refs[0].label}로</> : <> · 지난주 {A.in.signupsPrev}명</>}</>,
        }} />
        <MetricCards items={[
          { label: "7일 가입", value: String(A.in.signups7), unit: "명", base: `지난주 ${A.in.signupsPrev}명`, delta: delta(A.in.signups7, A.in.signupsPrev), hero: true },
          A.in.conv !== null
            ? { label: "방문 → 가입", value: A.in.conv.toFixed(1), unit: "%", base: `${A.in.visit!.toLocaleString()}명 중 ${A.in.signups7}명`, delta: convDelta }
            : { label: "방문 → 가입", value: "", pending: "방문 숫자 연결 후" },
          { label: "가입 → 이용권", value: String(A.in.new30 ? Math.round((A.in.new30Pass / A.in.new30) * 100) : 0), unit: "%", base: `30일 가입 ${A.in.new30}명 중 ${A.in.new30Pass}명` },
          { label: "가입 경로", value: "", pending: "경로 기록 후" },
        ]} />
        <div className="lw-grid">
          <section className={`lw ${A.in.refs.length ? "w7" : "w12"}`} aria-label="주별 가입"><h2>주별 가입 <small>명</small></h2>
            <Chart kind="bar" labels={A.weeks} series={[{ name: "가입", values: A.in.signupWeeks }]} ariaLabel="주별 가입" /></section>
          {A.in.refs.length > 0 && (
            <section className="lw w5" aria-label="들어온 곳"><h2>들어온 곳 <small>30일 방문</small></h2><Bars rows={A.in.refs.slice(0, 6)} /></section>
          )}
        </div>
      </>}
    </div>
  );
}
