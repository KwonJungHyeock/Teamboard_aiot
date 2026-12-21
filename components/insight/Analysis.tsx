"use client";

// 인사이트 분석 (/v3/an/in · run · content · money) — 유입 → 수업 → 콘텐츠 → 비용·매출.
//   맨 위 흐름 줄기(지금 구간이 보는 단계만 진하게) → 네 구간 숫자 탭, 아래는 고른 구간 하나만: 결론 한 문장 → 숫자 → 그림.
//   계산은 lib/insight/analysis.ts, 그리기 조각은 components/insight/an-kit.tsx.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { AnHead, Breakdown, MetricCards, Pending, PeopleList, StageStrip, StepFunnel, type StageKey } from "./an-kit";
import { Bars, Chart, Split, Why } from "./charts";
import { KitChart } from "./kit-chart";
import { RegionMap } from "./region-map";
import { RegionFix } from "./region-fix";
import { mapModel } from "@/lib/insight/map";
import type { Region } from "@/lib/insight/kr-region";
import { isInternal } from "@/lib/insight/words";
import { useToast } from "@/components/common/ui";
import { pfGet } from "./pf-cache";
import { FlowSpineLive } from "./flow-spine";
import { FlowNav } from "./flow-nav";
import type { FlowKey } from "@/lib/insight/flow";
import UnitPrice from "./UnitPrice";
import { compute, type CostData, type Settings } from "@/lib/insight/calc";
import { shortKit } from "@/lib/insight/map";
import { analysisModel, delta, share, type Analysis, type WebIn } from "@/lib/insight/analysis";
import type { RunKey } from "@/lib/insight/run";
import type { PfActivity, PfClass, PfDay, PfInternal, PfKit, PfPass, PfUser } from "@/lib/insight/words";
import type { WebView } from "@/lib/insight/vercel-web";
import { V3_BASE } from "@/lib/nav/routes";

export interface AnRaw {
  latest: { takenAt: string } | null;
  users: PfUser[]; passes: PfPass[]; classes: PfClass[]; kits: PfKit[]; daily: PfDay[]; dailyCustomer?: PfDay[];
  activity?: PfActivity[] | null; internal: PfInternal; regions?: Record<string, string>; me?: { admin: boolean };
}
export interface AnIns { settings: Settings; cost: { configured: boolean } & CostData }
// 구간마다 흐름 줄기에서 진하게 보일 단계
const SPINE: Record<StageKey, FlowKey[]> = { in: ["web", "signup"], run: ["pass", "class"], content: ["class"], money: ["paid"] };
const won = (v: number) => `${Math.round(v).toLocaleString("ko-KR")}`;

export default function AnalysisScreen({ stage }: { stage: StageKey }) {
  const [raw, setRaw] = useState<AnRaw | null>(null);
  const [ins, setIns] = useState<AnIns | null>(null);
  const [web, setWeb] = useState<WebIn | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    Promise.all([pfGet<AnRaw>("/api/ed/platform"), pfGet<AnIns>("/api/ed/platform/insights")])
      .then(([r, i]) => { setRaw(r); setIns(i); }).catch((e) => setErr(e instanceof Error ? e.message : "불러오지 못했습니다"));
    pfGet<WebView>("/api/ed/platform/web").then((w) => {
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
  // 제품 · 지역 지도(옛 요약에서 옮김) — 고르면 서로 걸러지고, 올려 두면 미리 보인다
  const [fReg, setFReg] = useState<Region | null>(null);
  const [hKit, setHKit] = useState<number | null>(null);
  const [hReg, setHReg] = useState<Region | null>(null);
  const [regions, setRegions] = useState<Record<string, string>>(raw.regions ?? {});
  const [fixOpen, setFixOpen] = useState(false);
  const [toast, show] = useToast();
  const now = Date.parse(raw.latest!.takenAt);
  const A: Analysis = useMemo(() => {
    const daily = raw.dailyCustomer ?? raw.daily;
    const C = compute({ now, users: raw.users, passes: raw.passes, classes: raw.classes, kits: raw.kits, daily, internal: raw.internal, prevUserScore: {}, cost: ins.cost.configured ? ins.cost : null, web: [], settings: ins.settings });
    return analysisModel({ now, users: raw.users, passes: raw.passes, classes: raw.classes, kits: raw.kits, daily, internal: raw.internal, activity: raw.activity, C, web, overrides: raw.regions });
  }, [raw, ins, web, now]);
  const map = useMemo(() => {
    const people = raw.users.filter((u) => !u.deletedAt && !isInternal(u, raw.internal));
    return mapModel({ classes: raw.classes, kits: raw.kits, passes: raw.passes, memberSchools: people.map((u) => u.school), customerIds: new Set(people.map((u) => u.id)),
      now, focusKit: hKit ?? fKit, focusRegion: hReg ?? fReg, overrides: regions });
  }, [raw, now, fKit, fReg, hKit, hReg, regions]);
  const R = A.run.model, S = (k: RunKey) => R.steps.find((s) => s.key === k)!;
  const go = (k: StageKey) => router.push(`${V3_BASE}/an/${k}`);

  const worst = R.worst, wi = worst ? R.steps.findIndex((s) => s.key === worst) : -1;
  const wPrev = wi > 0 ? [...R.steps.slice(0, wi)].reverse().find((s) => s.n !== null) ?? null : null;
  const lost = worst && wPrev ? (wPrev.n ?? 0) - (S(worst).n ?? 0) : 0;
  const strip = {
    in: { value: String(A.in.signups7), unit: "명", what: "7일 가입", delta: delta(A.in.signups7, A.in.signupsPrev) },
    run: { value: String(A.run.week), unit: "명", what: "이번 주 수업", delta: delta(A.run.week, A.run.weekPrev), alert: worst ? "끊김" : undefined },
    content: A.content.chSel < 30 ? { value: String(A.content.chDone), unit: `/${A.content.chSel}`, what: "챕터 완료" } : { value: String(A.content.pc), unit: "%", what: "챕터 완료" },
    money: { value: A.money.perNow ? won(A.money.perNow) : "–", unit: "원", what: "수업 1회당", delta: A.money.perNow && A.money.perPrev ? delta(A.money.perNow, A.money.perPrev, "원", "down") : undefined },
  };
  const cd = A.in.conv !== null && A.in.convPrev !== null ? A.in.conv - A.in.convPrev : 0;
  // 가입 수가 ±1 이거나 1%p 안쪽이면 색 없이(잡음 규칙)
  const convNoise = Math.abs(cd) < 1 || Math.abs(A.in.signups7 - A.in.signupsPrev) <= 1;
  const convDelta = Math.abs(cd) >= 0.1 ? { text: `${cd > 0 ? "▲" : "▼"}${Math.abs(cd).toFixed(1)}%p`, tone: convNoise ? "none" as const : cd > 0 ? "good" as const : "bad" as const } : undefined;
  const first = share(S("session").n, S("signup").n), again = share(S("repeat").n, S("session").n), toPass = share(A.in.new30Pass, A.in.new30);
  const chap = share(A.content.chDone, A.content.chSel, "개");

  return (
    <div className="ed-page pf in lin an-page">
      <div className="pf-head"><h1 className="ed-h1">흐름</h1><FlowNav on="an" /></div>
      <FlowSpineLive active={SPINE[stage]} label="분석이 보는 흐름" />
      <StageStrip current={stage} values={strip} onGo={go} />

      {stage === "run" && <>
        <AnHead stage="run" verdict={worst && wPrev
          ? { tone: "bad", text: <><b>{wPrev.label} → {S(worst).label}</b>에서 가장 많이 멈춤</>, act: <button type="button" className="ed-btn sm" onClick={() => setSel(worst)}>{lost}명 보기</button> }
          : { tone: "good", text: <>크게 멈추는 단계 없음</> }} />
        <MetricCards items={[
          { label: "이번 주 수업한 선생님", value: String(A.run.week), unit: "명", base: `지난주 ${A.run.weekPrev}명`, delta: delta(A.run.week, A.run.weekPrev), hero: true, how: "최근 7일 수업 1회 이상인 회원 (내부 계정 뺌)", src: "AWS DB" },
          { label: "가입 → 첫 수업", value: first.value, unit: first.unit, base: first.base, how: "수업을 한 번이라도 연 회원 ÷ 가입 회원", src: "AWS DB" },
          { label: "첫 수업 → 다시 수업", value: again.value, unit: again.unit, base: again.base, how: "수업을 두 번 넘게 연 회원 ÷ 첫 수업 연 회원", src: "AWS DB" },
          { label: "학생 들어온 수업", value: "", pending: "2차 수집" },
        ]} />
        <div className="lw-grid">
          <section className="lw w12" aria-label="수업 실행 단계">
            <h2>가입 → 꾸준한 수업 <Why how="단계마다 그 단계까지 온 회원 수. 사이 숫자를 누르면 멈춘 회원 명단" src="AWS DB" /></h2>
            <StepFunnel steps={R.steps} worst={worst} selected={sel} onSelect={setSel} />
            {sel && R.stopped[sel] && <PeopleList title={`「${S(sel).label}」 전에 멈춤`} people={R.stopped[sel]!} now={now} />}
          </section>
          {A.run.cohorts.length > 1 && (
            <section className="lw w12" aria-label="가입 달별">
              <h2>가입한 달별 <small>단계까지 온 비율</small><Why how="가입한 달로 묶어 각 단계까지 온 비율" src="AWS DB" /></h2>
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
          { label: "챕터 끝낸 비율", value: chap.value, unit: chap.unit, base: chap.small ? chap.base : `고른 ${A.content.chSel}개 중 ${A.content.chDone}개`, hero: true, how: "열린 클래스에서 끝낸 챕터 ÷ 고른 챕터", src: "AWS DB" },
          { label: "이번 주 쓰인 제품", value: String(A.content.used7), unit: `/ ${A.content.kitsAll}`, how: "최근 7일 수업이 1회 이상인 제품 ÷ 공개 제품", src: "AWS DB" },
          ...(A.content.hot ? [{ label: "가장 활발", value: String(A.content.hot.index), unit: `% · ${shortKit(A.content.hot.name)}`, how: "이번 주 수업 ÷ 평소(30일 주 평균) — 30일 5회 넘는 제품만", src: "계산" as const }] : []),
          { label: "많이 멈추는 챕터", value: "", pending: "2차 수집" },
        ]} />
        <div className="lw-grid">
          <section className="lw w7" aria-label="제품별 수업">
            <h2 title="제품을 누르면 지도가 그 제품만">제품별 수업 <small>{fReg ? `${fReg}만` : "전체 지역"}</small><Why how="제품마다 최근 7 · 30일 수업 횟수 (내부 계정 뺌)" src="AWS DB" /></h2>
            <KitChart kits={map.kits} focus={fKit} onFocus={setFKit} onHover={setHKit} />
          </section>
          <section className="lw w5" aria-label="지역별 수업">
            <h2 title="지역을 누르면 제품 그래프가 그 지역만">지역별 수업 <small>{fKit ? shortKit(raw.kits.find((k) => k.id === fKit)?.name ?? "") : "전체 제품"}</small><Why how="클래스 학교 이름으로 지역을 정해 센 수업. 모르는 학교는 관리자가 정함" src="계산" /></h2>
            <RegionMap regions={map.regions} focus={fReg} hover={hReg} onFocus={setFReg} onHover={setHReg} unknown={map.unknownSchools} known={map.knownSchools} onFix={raw.me?.admin ? () => setFixOpen(true) : undefined} />
          </section>
          {(fKit || fReg) && (
            <p className="pu-focus" role="status">
              보는 중 {fKit && <span className="chip">{shortKit(raw.kits.find((k) => k.id === fKit)?.name ?? "")}</span>}{fReg && <span className="chip">{fReg}</span>}
              <button type="button" className="ed-btn sm" onClick={() => { setFKit(null); setFReg(null); }}>모두 보기</button>
            </p>
          )}
          <section className="lw w7" aria-label="제품별 챕터 진도"><h2>제품별 챕터 진도 <Why how="제품별 끝낸 챕터 ÷ 고른 챕터 (열린 클래스)" src="AWS DB" /></h2>
            {A.content.prog.length ? <Bars share={false} fmt={(v) => `${v}%`} rows={A.content.prog.map((p) => p.sel < 30
              ? { label: shortKit(p.name), value: p.pc, shown: `${p.done}/${p.sel}개`, faint: true }
              : { label: shortKit(p.name), value: p.pc, note: `${p.done}/${p.sel}개`, tone: p.pc < 25 ? "mid" as const : undefined })} />
              : <p className="an-note">챕터를 고른 수업이 아직 없어요</p>}
          </section>
          <section className="lw w5" aria-label="챕터별 남는 비율"><h2 className="an-row-ttl">챕터별 남는 비율 <Pending>2차 수집</Pending></h2></section>
        </div>
      </>}

      {stage === "money" && <>
        <AnHead stage="money" verdict={{
          tone: A.money.ratio === null ? "mid" : A.money.ratio > 1 ? "bad" : "good",
          text: A.money.perNow ? <>수업 1회당 비용 <b>{won(A.money.perNow)}원</b>{A.money.perSessWeeks[0] ? <> · 8주 전 {won(A.money.perSessWeeks[0])}원</> : null}</> : <>이번 주 수업이 없어 1회당 비용을 못 냄</>,
          act: <span className="an-links"><Link href={`${V3_BASE}/insights`} className="ed-btn sm">비용 자세히</Link><a href="#price" className="ed-btn sm">가격 분석</a></span>,
        }} />
        <MetricCards items={[
          { label: "수업 1회당 비용", value: A.money.perNow ? won(A.money.perNow) : "–", unit: "원", base: `이번 주 ${A.money.sessWeeks[7]}회`, delta: strip.money.delta, hero: true, how: "한 달 운영비 ÷ 30 × 7 ÷ 이번 주 수업 수", src: ["Vercel", "직접 입력", "AWS DB"] },
          { label: "한 달 운영비", value: won(A.money.month), unit: "원", how: "Vercel 지난달 청구(없으면 이번 달 추정) + 설정에 넣은 AWS · 고정비", src: ["Vercel", "직접 입력"] },
          { label: "최근 30일 매출", value: won(A.money.r30), unit: "원", base: `판매 ${A.money.sales30}건`, how: "최근 30일 판매 이용권 × 가격표 − 수수료", src: ["AWS DB", "직접 입력"], delta: A.money.ratio !== null ? { text: `원가율 ${Math.round(A.money.ratio * 100)}%`, tone: A.money.ratio > 1 ? "bad" : "good" } : undefined },
          { label: "학생 1시간당 비용", value: "", pending: "2차 수집" },
        ]} />
        <div className="lw-grid">
          <section className="lw w6" aria-label="주별 수업 1회당 비용"><h2>주별 수업 1회당 비용 <small>원</small><Why how="주 비용(한 달 운영비 ÷ 30 × 7) ÷ 그 주 수업 수" src="계산" /></h2>
            <Chart kind="bar" labels={A.weeks} series={[{ name: "수업 1회당 비용", values: A.money.perSessWeeks }]} fmt={(v) => won(v)} ariaLabel="주별 수업 1회당 비용" /></section>
          <section className="lw w6" aria-label="주별 수업 수"><h2>주별 수업 수 <small>회</small><Why how="날짜별 수업 기록을 7일씩 더함" src="AWS DB" /></h2>
            <Chart kind="line" labels={A.weeks} series={[{ name: "수업", values: A.money.sessWeeks, area: true }]} ariaLabel="주별 수업 수" /></section>
          {A.money.contents.length > 0 && (
            <section className="lw w7" aria-label="제품별 한 달 원가"><h2>제품별 한 달 원가 <Why how="제품에 이어진 Vercel 비용 + 공통비를 30일 수업 비율로 나눔" src="계산" /></h2>
              <Bars fmt={(v) => `${won(v)}원`} rows={A.money.contents.slice(0, 7).map((c) => ({ label: shortKit(c.name), value: c.total, note: c.perSession ? `1회당 ${won(c.perSession)}원` : undefined }))} /></section>
          )}
          <section className={`lw ${A.money.contents.length ? "w5" : "w12"}`} aria-label="비용 구조"><h2>비용 구조 <Why how="항목 이름으로 고정(서버 · 구독)과 변동(사용량)을 나눔" src="계산" /></h2>
            <Split fmt={(v) => `${won(v)}원`} parts={[{ label: "고정", value: A.money.fixed, color: 1 }, { label: "변동", value: A.money.variable, color: 2 }]} />
            <h2 className="an-row-ttl an-gap">서버 전송량 <Pending>2차 수집</Pending></h2></section>
        </div>
        <UnitPrice embedded />
      </>}
      {fixOpen && <RegionFix unknown={map.unknownList} regions={regions as Record<string, Region>} onClose={() => setFixOpen(false)} onErr={show} onSaved={(r) => setRegions(r)} />}
      {toast}

      {stage === "in" && <>
        <AnHead stage="in" verdict={{
          tone: A.in.signups7 >= A.in.signupsPrev ? "good" : "mid",
          text: <>새 선생님 <b>{A.in.signups7}명</b>{A.in.refs[0] ? <> · 가장 많이 {A.in.refs[0].label}로</> : <> · 지난주 {A.in.signupsPrev}명</>}</>,
        }} />
        <MetricCards items={[
          { label: "7일 가입", value: String(A.in.signups7), unit: "명", base: `지난주 ${A.in.signupsPrev}명`, delta: delta(A.in.signups7, A.in.signupsPrev), hero: true, how: "가입일이 최근 7일 안인 회원 (내부 계정 · 탈퇴 뺌)", src: "AWS DB" },
          A.in.conv !== null
            ? { label: "방문 → 가입", value: A.in.conv.toFixed(1), unit: "%", base: `${A.in.visit!.toLocaleString()}명 중 ${A.in.signups7}명`, delta: convDelta, how: "7일 가입 ÷ 플랫폼 첫 화면 7일 방문자", src: ["AWS DB", "Vercel"] }
            : { label: "방문 → 가입", value: "", pending: "방문 숫자 연결 후" },
          { label: "가입 → 이용권", value: toPass.value, unit: toPass.unit, base: toPass.small ? toPass.base : `30일 가입 ${A.in.new30}명 중 ${A.in.new30Pass}명`, how: "30일 안 가입 회원 중 이용권이 하나라도 있는 비율", src: "AWS DB" },
          { label: "가입 경로", value: "", pending: "경로 기록 후" },
        ]} />
        <div className="lw-grid">
          <section className={`lw ${A.in.refs.length ? "w7" : "w12"}`} aria-label="주별 가입"><h2>주별 가입 <small>명</small><Why how="가입일로 7일씩 묶어 셈 (내부 계정 뺌)" src="AWS DB" /></h2>
            <Chart kind="bar" labels={A.weeks} series={[{ name: "가입", values: A.in.signupWeeks }]} ariaLabel="주별 가입" /></section>
          {A.in.refs.length > 0 && (
            <section className="lw w5" aria-label="들어온 곳"><h2>들어온 곳 <small>30일 방문</small><Why how="Vercel 이 센 방문자의 이전 주소" src="Vercel" /></h2><Bars rows={A.in.refs.slice(0, 6)} /></section>
          )}
        </div>
      </>}
    </div>
  );
}
