"use client";

// 요약 (/v3/pulse) — 누구나 열자마자 「지금 어떤지 · 오늘 뭘 하면 되는지」.
//   오늘의 팀 미션(연락 n건) · 연속 기록 · 월 목표(페이스) · 결론 3줄 · 오늘 연락할 회원(결과 한 번에 남기기) · 배지 · 이번 주 기여
//   계산: lib/platform-pulse.ts. 연락 기록: /api/ed/platform/contact (0055)
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { compute, type CalcInput, type CostData, type Settings, type Targets } from "@/lib/platform-calc";
import { ACT_LABEL, computePulse, type Act, type ActKind, type ContactStats } from "@/lib/platform-pulse";
import type { PfClass, PfDay, PfInternal, PfKit, PfPass, PfUser } from "@/lib/platform-words";
import { api, Modal, useToast } from "../ui";
import { Glossary } from "../platform-help";
import { RequestUpload } from "../request-upload";
import { Chart, Num, Spark } from "../charts";
import { FlowBoard } from "../flow-board";
import { flowModel } from "@/lib/platform-flow";
import { mapModel } from "@/lib/platform-map";
import type { Region } from "@/lib/kr-region";
import { isInternal } from "@/lib/platform-words";
import { KitChart } from "../kit-chart";
import { RegionMap } from "../region-map";
import { RegionFix } from "../region-fix";
import { OpsStrip } from "../ops-strip";
import type { WebView } from "@/lib/vercel-web";

interface Raw {
  latest: { takenAt: string; source: string; extra: { quality?: { openSessions: number; longSessions: number; medianMinutes: number | null } } } | null;
  users: PfUser[]; passes: PfPass[]; classes: PfClass[]; kits: PfKit[]; daily: PfDay[]; dailyCustomer?: PfDay[]; activityOk?: boolean;
  prevScore: { c: Record<number, number>; u: Record<number, number> }; internal: PfInternal; me: { admin: boolean; canConsult: boolean }; regions?: Record<string, Region>;
}
interface Ins { settings: Settings; cost: { configured: boolean } & CostData; admin: boolean }
const RESULTS: { v: string; label: string }[] = [
  { v: "done", label: "연락함" }, { v: "noanswer", label: "부재" }, { v: "interested", label: "관심 있음" }, { v: "bought", label: "구매함" }, { v: "declined", label: "거절" },
];
const won = (v: number) => `${Math.round(v).toLocaleString("ko-KR")}원`;
// 숫자 줄에서 누르면 아래 그래프가 그 숫자의 하루 추이로 바뀐다
type TrendKey = "signups" | "active" | "sessions" | "passes";
type Calc = ReturnType<typeof compute>;
const sum30 = (d: PfDay[], f: TrendKey) => d.slice(-30).reduce((a, x) => a + x[f], 0);
const TREND: { key: TrendKey; field: TrendKey; label: string; title: string; value: (c: Calc, d: PfDay[]) => string; sub: (c: Calc) => string }[] = [
  { key: "signups", field: "signups", label: "회원", title: "하루 가입", value: (c) => `${c.people.toLocaleString()}명`, sub: () => "내부 계정 뺌" },
  { key: "active", field: "active", label: "최근 7일 접속", title: "하루 접속자", value: (c) => `${c.active7}명`, sub: (c) => `회원의 ${Math.round((c.active7 / Math.max(1, c.people)) * 100)}%` },
  { key: "sessions", field: "sessions", label: "30일 수업", title: "하루 수업", value: (_c, d) => `${sum30(d, "sessions").toLocaleString()}회`, sub: () => "수업을 연 횟수" },
  { key: "passes", field: "passes", label: "유료 이용 중", title: "하루 이용권 지급", value: (c) => `${c.paidUsers}명`, sub: (c) => `회원의 ${Math.round(c.gauges.paidRate * 100)}%` },
];
const kst = (iso: string) => { const s = new Date(Date.parse(iso) + 9 * 3_600_000).toISOString(); return `${s.slice(5, 7)}.${s.slice(8, 10)} ${s.slice(11, 16)}`; };

export default function Pulse() {
  const [raw, setRaw] = useState<Raw | null>(null);
  const [ins, setIns] = useState<Ins | null>(null);
  const [cs, setCs] = useState<ContactStats | null>(null);
  const [web7, setWeb7] = useState<number | null>(null);
  // 제품 · 지역 — 고르면(누르면) 서로 걸러지고, 올려 두면 미리 보인다
  const [fKit, setFKit] = useState<number | null>(null);
  const [fReg, setFReg] = useState<Region | null>(null);
  const [hKit, setHKit] = useState<number | null>(null);
  const [hReg, setHReg] = useState<Region | null>(null);
  const [err, setErr] = useState("");
  const [goalOpen, setGoalOpen] = useState(false);
  const [fixOpen, setFixOpen] = useState(false);
  const [party, setParty] = useState(0);
  const [trend, setTrend] = useState<TrendKey>("signups");
  const [toast, show] = useToast();
  const load = useCallback(async () => {
    try {
      const [r, i, c] = await Promise.all([api<Raw>("/api/ed/platform"), api<Ins>("/api/ed/platform/insights"), api<ContactStats>("/api/ed/platform/contact").catch(() => null)]);
      setRaw(r); setIns(i); setCs(c); setErr("");
    } catch (e) { setErr(e instanceof Error ? e.message : "불러오지 못했습니다"); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  // 웹 방문(플랫폼 첫 화면, 7일) — 흐름판 첫 노드. 없으면 노드를 그리지 않는다
  useEffect(() => {
    api<WebView>("/api/ed/platform/web").then((w) => {
      const f = w.configured ? w.projects.find((p) => p.name === "eduino-aiot-frontend") : undefined;
      setWeb7(f?.v7 ? f.v7.visitors : null);
    }).catch(() => setWeb7(null));
  }, []);
  // 연락 기록은 바로 — 화면이 보이는 동안 45초마다 다시 본다(다른 팀원이 남긴 것도 흐름판에 흐른다)
  useEffect(() => {
    const t = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      api<ContactStats>("/api/ed/platform/contact").then(setCs).catch(() => {});
    }, 45_000);
    return () => clearInterval(t);
  }, []);

  const input = useMemo<CalcInput | null>(() => (raw?.latest && ins ? {
    now: Date.parse(raw.latest.takenAt), users: raw.users, passes: raw.passes, classes: raw.classes, kits: raw.kits, daily: raw.dailyCustomer ?? raw.daily,
    internal: raw.internal, prevUserScore: raw.prevScore.u, quality: raw.latest.extra.quality,
    cost: ins.cost.configured ? ins.cost : null, web: [], settings: ins.settings,
  } : null), [raw, ins]);
  const C = useMemo(() => (input ? compute(input) : null), [input]);
  const P = useMemo(() => (input && C ? computePulse(input, C, cs) : null), [input, C, cs]);
  const map = useMemo(() => {
    if (!raw?.latest) return null;
    const people = raw.users.filter((u) => !u.deletedAt && !isInternal(u, raw.internal));
    return mapModel({
      classes: raw.classes, kits: raw.kits, passes: raw.passes, memberSchools: people.map((u) => u.school), customerIds: new Set(people.map((u) => u.id)),
      now: Date.parse(raw.latest.takenAt), focusKit: hKit ?? fKit, focusRegion: hReg ?? fReg, overrides: raw.regions,
    });
  }, [raw, fKit, fReg, hKit, hReg]);
  const lastContact = useMemo(() => {
    const l = [...(cs?.last ?? [])].sort((a, b) => Date.parse(b.at) - Date.parse(a.at))[0];
    if (!l) return null;
    const res = RESULTS.find((r) => r.v === l.result)?.label ?? "연락";
    return { who: l.who, what: `${ACT_LABEL[l.kind as ActKind]?.title ?? ""} 회원 — ${res}`, at: l.at };
  }, [cs]);
  const flow = useMemo(() => (input && P ? flowModel(input, P.acts, cs, web7) : null), [input, P, cs, web7]);

  if (err) return <div className="ed-page pf pu lin"><h1 className="ed-h1">요약</h1><div className="ed-err">{err}</div></div>;
  if (!raw || !ins) return <div className="ed-page pf pu lin"><h1 className="ed-h1">요약</h1><div className="ed-empty">불러오는 중</div></div>;
  if (!raw.latest || !C || !P) return (
    <div className="ed-page pf pu lin"><h1 className="ed-h1">요약</h1>
      <div className="pf-empty"><b>플랫폼 데이터가 아직 없습니다.</b><p>매일 새벽 4시 플랫폼 수집기가 보내면 여기에 오늘의 목표와 연락할 회원이 나타납니다.</p></div></div>
  );
  const canAct = raw.me.canConsult;
  const last30 = (raw.dailyCustomer ?? raw.daily).slice(-30);
  const T = TREND.find((t) => t.key === trend) ?? TREND[0];
  const ring = Math.min(1, P.todayContacts / Math.max(1, P.mission));
  const stale = Math.floor((Date.now() - Date.parse(raw.latest.takenAt)) / 86_400_000);
  const onLogged = (wasBelow: boolean, nowCount: number) => {
    void load();
    if (wasBelow && nowCount >= P.mission) { setParty(Date.now()); show(`오늘 미션 달성! 🔥 ${P.streak + (P.todayContacts >= P.mission ? 0 : 1)}일 연속`); }
  };

  return (
    <div className="ed-page pf pu lin">
      <div className="pf-head">
        <h1 className="ed-h1">요약</h1>
        <span className={`pf-when${stale >= 2 ? " warn" : ""}`}>{kst(raw.latest.takenAt)} 기준 · {raw.latest.source === "collector" ? "수집기 정상" : "올린 파일"} · 매일 새벽 4시 갱신{stale >= 2 ? ` · ${stale}일 지남` : ""}</span>
        <span className="pf-sp" />
        {ins.admin && (ins.settings.priceRows ?? []).length > 0 && <RequestUpload kits={raw.kits} internal={raw.internal} onDone={(t) => { show(t); void load(); }} />}
        <Glossary />
      </div>
      {ins.admin && !(ins.settings.priceRows ?? []).length && (
        <RequestUpload big kits={raw.kits} internal={raw.internal} onDone={(t) => { show(t); void load(); }} />
      )}

      <OpsStrip takenAt={raw.latest.takenAt} collector={raw.latest.source === "collector"} openSessions={raw.latest.extra.quality?.openSessions}
        last={lastContact} polling />

      {/* Linear Insights 결: 위젯 하나 = 질문 하나 · 큰 제목 · 큰 숫자 · 표는 칸 선 · 색은 상태에만 */}
      <div className="lw-grid">
        <section className="lw w12 fb-card" aria-label="회원 흐름 · 지금 상황">
          <h2 title="노드를 누르면 그 목록으로">회원 흐름 <small>{kst(raw.latest.takenAt)} 기준</small></h2>
          {flow && <FlowBoard model={flow} lines={P.lines} note="회원 숫자 매일 새벽 4시 · 연락은 바로" />}
        </section>

        {map && (
          <>
            <section className="lw w7" aria-label="제품별 수업 활성">
              <h2 title="제품을 누르면 지도가 그 제품만">제품별 수업 활성 <small>{fReg ? `${fReg} 수업만` : "전체 지역"}</small></h2>
              <KitChart kits={map.kits} focus={fKit} onFocus={setFKit} onHover={setHKit} />
            </section>
            <section className="lw w5" aria-label="지역별 수업">
              <h2 title="지역을 누르면 제품 그래프가 그 지역만">지역별 수업 <small>{fKit ? `${raw.kits.find((k) => k.id === fKit)?.name ?? ""}만` : "전체 제품"}</small></h2>
              <RegionMap regions={map.regions} focus={fReg} hover={hReg} onFocus={setFReg} onHover={setHReg} unknown={map.unknownSchools} known={map.knownSchools} onFix={raw.me.admin ? () => setFixOpen(true) : undefined} />
            </section>
            {(fKit || fReg) && (
              <p className="pu-focus" role="status">
                보는 중 {fKit && <span className="chip">{raw.kits.find((k) => k.id === fKit)?.name}</span>}{fReg && <span className="chip">{fReg}</span>}
                <button type="button" className="ed-btn sm" onClick={() => { setFKit(null); setFReg(null); }}>모두 보기</button>
              </p>
            )}
          </>
        )}

        <section className="lw w4" aria-label="오늘의 팀 미션">
          <h2>오늘 팀 미션</h2>
          <div className="lw-big"><Num v={String(P.todayContacts)} /><small> / {P.mission}명</small></div>
          <div className="lw-pips" aria-hidden="true">{Array.from({ length: Math.min(P.mission, 20) }, (_, i) => <i key={i} className={i < P.todayContacts ? "on" : ""} />)}</div>
          <p className="lw-say">{ring >= 1 ? "달성! 내일도 이어 가면 연속 기록이 늘어요." : `${P.mission - P.todayContacts}명 남았어요. 아래 목록에서 결과만 눌러 주세요.`}</p>
          <div className="lw-foot">
            <div className="pu-week" aria-label="최근 7일 미션">
              {P.week.map((w) => <span key={w.d} className={w.hit ? "hit" : w.n ? "part" : ""} title={`${w.d.slice(5)} · ${w.n}건`}><i />{["일", "월", "화", "수", "목", "금", "토"][new Date(`${w.d}T00:00:00Z`).getUTCDay()]}</span>)}
            </div>
            <small>🔥 {P.streak}일 연속 · 최고 {P.best}일</small>
          </div>
        </section>

        <section className="lw w8" aria-label="이번 달 팀 목표">
          <h2>이번 달 팀 목표 <small>{P.day}일째 · {P.left}일 남음</small>
            {ins.admin && <button type="button" className="ed-btn sm gh" onClick={() => setGoalOpen(true)}>목표 정하기</button>}</h2>
          {P.goals.length === 0 ? (
            <p className="lw-say">아직 월 목표가 없어요. {ins.admin ? "「목표 정하기」에서 정하면 하루 몫과 앞섬/뒤처짐이 보여요." : "관리자가 목표를 정하면 여기에 나타나요."}</p>
          ) : (
            <div className="lw-table goals">
              <div className="hd"><span>목표</span><span>지금 / 목표</span><span>이번 달 진행</span><span>오늘 몫</span></div>
              {P.goals.map((g) => {
                const f = (v: number) => (g.money ? won(v) : `${Math.round(v).toLocaleString()}${g.unit}`);
                const st = g.done >= g.goal ? "win" : g.ahead ? "ahead" : "behind";
                return (
                  <div key={g.key} className={st}>
                    <span><i className={`lw-dot ${st}`} />{g.label}</span>
                    <span className="num"><b>{f(g.done)}</b> / {f(g.goal)}</span>
                    <span className="lw-bar" title={`오늘까지 페이스 ${f(g.pace)}`}><em><i style={{ width: `${Math.min(1, g.done / g.goal) * 100}%` }} /><s style={{ left: `${Math.min(1, g.pace / g.goal) * 100}%` }} /></em></span>
                    <span className="num">{g.done >= g.goal ? "달성 🎉" : f(Math.ceil(g.todayNeed))}</span>
                  </div>
                );
              })}
            </div>
          )}
        </section>


        {TREND.map((t) => (
          <section key={t.key} className="lw w3 stat">
            <h2>{t.label}</h2><div className="lw-big"><Num v={t.value(C, raw.dailyCustomer ?? raw.daily)} /></div><small>{t.sub(C)}</small>
            <Spark values={last30.map((d) => d[t.field])} />
          </section>
        ))}
        <section className="lw w12" aria-label="추이">
          <h2>{T.title} <small>최근 30일 · {T.key === "signups" || T.key === "passes" || raw.activityOk ? "내부 계정 뺌" : "내부 계정 포함 — 수집기 새 판부터 뺌"}</small>
            <span className="lw-tabs" role="tablist">
              {TREND.map((t) => <button key={t.key} type="button" role="tab" aria-selected={trend === t.key} className={trend === t.key ? "on" : ""} onClick={() => setTrend(t.key)}>{t.label}</button>)}
            </span>
          </h2>
          <Chart labels={last30.map((d) => `${d.d.slice(5, 7)}.${d.d.slice(8, 10)}`)} height={240} ariaLabel={`${T.title} 최근 30일`}
                 series={[{ name: T.title, values: last30.map((d) => d[T.field]), area: true }]} fmt={(v) => `${Math.round(v).toLocaleString("ko-KR")}`} />
        </section>
        <Link href="/v3/insights" className="lw w6 stat link"><h2>한 달 운영비 <i>↗</i></h2><div className="lw-big"><Num v={won(C.cost.month)} /></div><small>회원 1명당 {won(C.cost.perActive)}</small></Link>
        <Link href="/v3/insights" className="lw w6 stat link"><h2>최근 30일 매출 <i>↗</i></h2><div className="lw-big"><Num v={won(C.revenue.r30)} /></div><small>{C.revenue.r30 ? `원가율 ${Math.round((C.cost.month / C.revenue.r30) * 100)}%` : "확인된 판매 없음"}</small></Link>

        <section id="acts" className="lw w12 pu-acts" aria-label="오늘 연락할 회원">
          <h2 title={canAct ? "결과를 누르면 팀 미션에 더해져요" : "보기 전용 계정은 기록할 수 없어요"}>오늘 연락할 회원 <small>{P.acts.length}명{canAct ? "" : " · 보기 전용"}</small></h2>
          {P.acts.length === 0 ? <p className="lw-say">지금은 연락할 회원이 없어요 👍</p> : (
            (Object.keys(ACT_LABEL) as ActKind[]).filter((k) => P.acts.some((a) => a.kind === k)).map((k) => (
              <div key={k} id={`act-${k}`} className="pu-group">
                <h3 title={ACT_LABEL[k].why}>{ACT_LABEL[k].title} <small>{ACT_LABEL[k].say}</small></h3>
                {P.acts.filter((a) => a.kind === k).map((a) => <ActRow key={`${a.kind}${a.pid}`} a={a} canAct={canAct} before={P.todayContacts} onDone={onLogged} onErr={show} />)}
              </div>
            ))
          )}
        </section>

        <section className="lw w6" aria-label="배지">
          <h2>배지 <small>팀이 함께 모아요</small></h2>
          <div className="pu-badges">
            {P.badges.map((b) => <div key={b.key} className={b.got ? "got" : ""} title={b.got ? "획득" : b.hint}><i>{b.icon}</i><b>{b.label}</b><small>{b.got ? "획득!" : b.hint}</small></div>)}
          </div>
        </section>
        <section className="lw w6" aria-label="이번 주 연락 기여">
          <h2>이번 주 연락 기여 <small>월요일부터</small></h2>
          {P.weekBoard.length === 0 ? <p className="lw-say">이번 주 첫 연락을 남겨 보세요</p> : (
            <div className="lw-table board">
              <div className="hd"><span>누가</span><span>연락</span></div>
              {P.weekBoard.map((w, i) => <div key={w.who}><span>{i === 0 ? "🥇 " : i === 1 ? "🥈 " : i === 2 ? "🥉 " : ""}{w.who}</span><span className="num">{w.n}건</span></div>)}
            </div>
          )}
        </section>
      </div>

      {party > 0 && <Confetti key={party} />}
      {fixOpen && map && <RegionFix unknown={map.unknownList} regions={raw.regions ?? {}} onClose={() => setFixOpen(false)} onErr={show}
        onSaved={(r) => setRaw((x) => (x ? { ...x, regions: r } : x))} />}
      {goalOpen && <GoalModal settings={ins.settings} onClose={() => setGoalOpen(false)} onSaved={(s) => { setIns({ ...ins, settings: s }); show("목표를 저장했습니다"); }} />}
      {toast}
    </div>
  );
}

function ActRow({ a, canAct, before, onDone, onErr }: { a: Act; canAct: boolean; before: number; onDone: (wasBelow: boolean, now: number) => void; onErr: (t: string) => void }) {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState("");
  const open = async () => {
    try { setEmail((await api<{ email: string }>(`/api/ed/platform/contact/${a.pid}`)).email); }
    catch (e) { onErr(e instanceof Error ? e.message : "연락처를 열지 못했습니다"); }
  };
  const log = async (result: string) => {
    setBusy(true);
    try { await api("/api/ed/platform/contact", { method: "POST", body: { pid: a.pid, kind: a.kind, result } }); setDone(result); onDone(true, before + 1); }
    catch (e) { onErr(e instanceof Error ? e.message : "남기지 못했습니다"); }
    finally { setBusy(false); }
  };
  return (
    <div className={`pu-act${done ? " done" : ""}`}>
      <span className="who"><b>{a.name || "(이름 없음)"}</b><small>{a.sub || "—"}</small></span>
      <span className="due">{a.due}{a.last && <small>마지막 연락 {a.last.who} · {a.last.at.slice(5, 10).replace("-", ".")}</small>}</span>
      <span className="mail">{email ? <a href={`mailto:${email}`}>{email}</a> : <>{a.email}{canAct && <button type="button" className="ed-btn sm gh" onClick={() => void open()}>연락처 보기</button>}</>}</span>
      <span className="res">
        {done ? <em className="cx-chip good">{RESULTS.find((r) => r.v === done)?.label} ✓</em>
          : canAct ? RESULTS.map((r) => <button key={r.v} type="button" className="ed-btn sm" disabled={busy} onClick={() => void log(r.v)}>{r.label}</button>) : null}
      </span>
    </div>
  );
}

function Confetti() {
  const bits = useMemo(() => Array.from({ length: 36 }, (_, i) => ({ i, x: Math.random() * 100, d: Math.random() * 0.6, r: Math.random() * 360, c: (i % 4) + 1 })), []);
  return <div className="pu-confetti" aria-hidden="true">{bits.map((b) => <i key={b.i} className={`cx-f${b.c}`} style={{ left: `${b.x}%`, animationDelay: `${b.d}s`, transform: `rotate(${b.r}deg)` }} />)}</div>;
}

function GoalModal({ settings, onClose, onSaved }: { settings: Settings; onClose: () => void; onSaved: (s: Settings) => void }) {
  const T: Targets = { costRatio: [0.5, 1], activeRate: [0.4, 0.2], paidRate: [0.15, 0.05], avgScore: [60, 25], revenueMonthly: null, missionDaily: 5, ...(settings.targets ?? {}) };
  const [f, setF] = useState({ signupsMonthly: T.signupsMonthly ?? "", activationsMonthly: T.activationsMonthly ?? "", paidMonthly: T.paidMonthly ?? "", revenueMonthly: T.revenueMonthly ?? "", missionDaily: T.missionDaily ?? 5 });
  const [msg, setMsg] = useState("");
  const save = async () => {
    const n = (v: number | string) => (v === "" ? null : Number(v));
    try {
      const r = await api<{ settings: Settings }>("/api/ed/platform/insights", { method: "PUT", body: { targets: {
        signupsMonthly: n(f.signupsMonthly), activationsMonthly: n(f.activationsMonthly), paidMonthly: n(f.paidMonthly), revenueMonthly: n(f.revenueMonthly), missionDaily: Number(f.missionDaily) || 5 } } });
      onSaved(r.settings); onClose();
    } catch (e) { setMsg(e instanceof Error ? e.message : "저장하지 못했습니다"); }
  };
  const row = (k: keyof typeof f, label: string, unit: string, hint: string) => (
    <label className="in-row"><span>{label} <small>{hint}</small></span>
      <input className="ed-input" type="number" min={0} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value === "" ? "" : Number(e.target.value) })} /><em>{unit}</em></label>
  );
  return (
    <Modal onClose={onClose} label="이번 달 팀 목표" width={560}>
      <div className="pf-key in-set">
        <h2>이번 달 팀 목표</h2>
        <p>비워 두면 그 목표는 안 보여요. 날마다 「오늘 몫」 = 남은 목표 ÷ 남은 날짜로 계산합니다.</p>
        {row("signupsMonthly", "새 가입", "명", "한 달")}
        {row("activationsMonthly", "무료권 시작", "명", "받고 「사용」 누른 수")}
        {row("paidMonthly", "새 유료 이용권", "건", "판매 · 지급 포함")}
        {row("revenueMonthly", "매출", "원", "수수료 뺀 금액")}
        {row("missionDaily", "하루 연락 미션", "건", "팀 전체")}
        <div className="in-actions"><button type="button" className="ed-btn" onClick={onClose}>닫기</button><button type="button" className="ed-btn pri" onClick={() => void save()}>저장</button></div>
        {msg && <p className="st">{msg}</p>}
      </div>
    </Modal>
  );
}
