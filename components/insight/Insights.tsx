"use client";

// 운영 분석 (/v3/insights) — 플랫폼 원본 데이터(플랫폼 현황) + Vercel 비용 · 방문을 계산해 게이지 · 그래프로 본다.
//   비용: Vercel 자동 + 관리자가 넣는 고정비(AWS 등) / 매출: 판매 이용권 × 관리자가 넣는 플랜 가격
//   계산은 lib/insight/calc.ts 한 곳 — 숫자 옆 「?」에 어떻게 셌는지 적는다
import { useCallback, useEffect, useMemo, useState } from "react";
import { Bars, Chart, Gauge, Num, Split, toneOf } from "./charts";
import { computeUnit, costAt, type Unit } from "@/lib/insight/unit";
import { compute, type Calc, type CalcInput, type CostData, type FixedCost, type PriceRow, type Settings, type Targets, type WebProj } from "@/lib/insight/calc";
import { readXlsx } from "@/lib/files/xlsx-read";
import { importRequestForm, type ImportResult } from "@/lib/insight/import-xlsx";
import type { PfClass, PfDay, PfInternal, PfKit, PfPass, PfUser } from "@/lib/insight/words";
import { api, Modal, Seg, useToast } from "@/components/common/ui";
import { Glossary } from "./platform-help";
import { pfGet } from "./pf-cache";
import { FlowSpineLive } from "./flow-spine";

interface Raw {
  latest: { takenAt: string; extra: { quality?: { openSessions: number; longSessions: number; medianMinutes: number | null } } } | null;
  users: PfUser[]; passes: PfPass[]; classes: PfClass[]; kits: PfKit[]; daily: PfDay[]; dailyCustomer?: PfDay[]; activityOk?: boolean;
  prevScore: { c: Record<number, number>; u: Record<number, number> }; internal: PfInternal;
}
interface Ins { settings: Settings; cost: ({ configured: boolean; stale?: boolean; error?: string } & CostData); admin: boolean }
type WebView = { configured: false } | { configured: true; projects: WebProj[] };

const won = (v: number) => `${Math.round(v).toLocaleString("ko-KR")}원`;
const wonS = (v: number) => (Math.abs(v) >= 10_000 ? `${(v / 10_000).toFixed(v >= 1_000_000 ? 0 : 1)}만원` : won(v));
const pct = (v: number) => `${Math.round(v * 100)}%`;
const SCALE = [1, 2, 5, 10];
const kst = (iso: string) => { const s = new Date(Date.parse(iso) + 9 * 3_600_000).toISOString(); return `${s.slice(5, 7)}.${s.slice(8, 10)} ${s.slice(11, 16)}`; };

export default function Insights() {
  const [raw, setRaw] = useState<Raw | null>(null);
  const [ins, setIns] = useState<Ins | null>(null);
  const [web, setWeb] = useState<WebProj[]>([]);
  const [err, setErr] = useState("");
  const [setOpen, setSetOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sec, setSec] = useState<"sum" | "cost" | "rev" | "fc">("sum");
  const [toast, show] = useToast();

  const load = useCallback(async (refresh = false, fresh = true) => {
    setBusy(true);
    try {
      const [r, i] = await Promise.all([pfGet<Raw>("/api/ed/platform", { fresh }), refresh ? api<Ins>("/api/ed/platform/insights?refresh=1") : pfGet<Ins>("/api/ed/platform/insights", { fresh })]);
      setRaw(r); setIns(i); setErr("");
      pfGet<WebView>("/api/ed/platform/web").then((w) => setWeb(w.configured ? w.projects : [])).catch(() => setWeb([]));
    } catch (e) { setErr(e instanceof Error ? e.message : "불러오지 못했습니다"); }
    finally { setBusy(false); }
  }, []);
  useEffect(() => { void load(false, false); }, [load]);

  const input = useMemo<CalcInput | null>(() => {
    if (!raw?.latest || !ins) return null;
    return {
      now: Date.parse(raw.latest.takenAt), users: raw.users, passes: raw.passes, classes: raw.classes, kits: raw.kits, daily: raw.dailyCustomer ?? raw.daily,
      internal: raw.internal, prevUserScore: raw.prevScore.u, quality: raw.latest.extra.quality,
      cost: ins.cost.configured ? ins.cost : null, web, settings: ins.settings,
    };
  }, [raw, ins, web]);
  const calc = useMemo<Calc | null>(() => (input ? compute(input) : null), [input]);
  const unit = useMemo<Unit | null>(() => (input && calc ? computeUnit(input, calc, web) : null), [input, calc, web]);

  if (err) return <div className="ed-page pf lin"><h1 className="ed-h1">비용 · 매출 분석</h1><div className="ed-err">{err}</div></div>;
  if (!raw || !ins) return <div className="ed-page pf lin"><h1 className="ed-h1">비용 · 매출 분석</h1><div className="ed-empty">계산하는 중</div></div>;
  if (!raw.latest || !calc) {
    return (
      <div className="ed-page pf lin">
        <h1 className="ed-h1">비용 · 매출 분석</h1>
        <div className="pf-empty"><b>플랫폼 데이터가 아직 없습니다.</b><p>「플랫폼 데이터」에 데이터가 들어오면 비용 · 매출 · 활성지수를 계산해 여기에 보여 줍니다.</p></div>
      </div>
    );
  }
  const C = calc, R = C.revenue, K = C.cost;
  const U: Unit | null = unit;
  const needPrices = R.unpriced.length > 0 || (Object.keys(ins.settings.prices).length === 0 && !(ins.settings.priceRows ?? []).length);
  return (
    <div className="ed-page pf in lin">
      <div className="pf-head">
        <h1 className="ed-h1">비용 · 매출 분석</h1>
        <span className="pf-when">플랫폼 {kst(raw.latest.takenAt)} 기준{ins.cost.fetchedAt ? ` · Vercel 비용 ${kst(ins.cost.fetchedAt)}` : ""} · 매일 새벽 4시 갱신</span>
        <span className="pf-sp" />
        <Glossary />
        {ins.admin && <div className="pf-admin">
          <button type="button" className="ed-btn sm pri" onClick={() => setSetOpen(true)}>설정</button>
        </div>}
      </div>
      <FlowSpineLive active={["paid"]} label="비용 · 매출이 보는 흐름" />
      {!ins.cost.configured && <div className="pf-stale">Vercel 토큰이 아직 없어 Vercel 비용이 0으로 계산됩니다. teamboard-aiot 환경변수 VERCEL_ANALYTICS_TOKEN 을 넣어 주세요.</div>}
      {ins.cost.error && <div className="pf-stale">Vercel 비용을 새로 못 가져왔습니다: {ins.cost.error}</div>}
      <Seg<"sum" | "cost" | "rev" | "fc"> value={sec} onChange={setSec} options={[
        { v: "sum", label: "요약" }, { v: "cost", label: "비용" }, { v: "rev", label: "매출 · 목표" }, { v: "fc", label: "예측" },
      ]} />
      {needPrices && <div className="pf-stale">플랜 가격이 비어 있어 매출 · 원가율이 0으로 나옵니다.{ins.admin ? " 「설정」에서 가격을 넣어 주세요." : " 관리자가 가격을 넣으면 계산됩니다."}</div>}

      {sec === "sum" && (<>
      <div className={`in-gauges${C.gauges.revenueTarget !== null ? " five" : ""}`}>
        {C.gauges.revenueTarget !== null && (
          <Gauge label="이번 달 목표 매출" value={Math.min(1, C.gauges.revenueTarget)} display={pct(C.gauges.revenueTarget)}
                 sub={`${wonS(R.month)} / 목표 ${wonS(R.target ?? 0)} · 이대로면 ${wonS(R.pace)}`}
                 tone={toneOf(R.pace / Math.max(1, R.target ?? 1), 1, 0.8)} marks={[{ at: R.day / R.dim, label: "오늘" }]} />
        )}
        <Gauge label="원가율" value={C.gauges.costRatio === null ? null : C.gauges.costRatio / 1.5} display={C.gauges.costRatio === null ? "—" : pct(C.gauges.costRatio)}
               sub={C.gauges.costRatio === null ? (needPrices ? "매출 0 — 가격 입력 필요" : "최근 30일 판매 없음") : "한 달 비용 ÷ 최근 30일 매출"}
               tone={toneOf(C.gauges.costRatio, C.targets.costRatio[0], C.targets.costRatio[1])} marks={[{ at: C.targets.costRatio[0] / 1.5, label: "목표" }]} />
        <Gauge label="7일 활성 비율" value={C.gauges.activeRate} display={pct(C.gauges.activeRate)} sub={`7일 접속 ${C.active7}명 ÷ 회원 ${C.people}명`}
               tone={toneOf(C.gauges.activeRate, C.targets.activeRate[0], C.targets.activeRate[1])} marks={[{ at: C.targets.activeRate[0], label: "목표" }]} />
        <Gauge label="유료 비율" value={C.gauges.paidRate / 0.5} display={pct(C.gauges.paidRate)} sub={`유료 이용 중 ${C.paidUsers}명 ÷ 회원 ${C.people}명`}
               tone={toneOf(C.gauges.paidRate, C.targets.paidRate[0], C.targets.paidRate[1])} marks={[{ at: C.targets.paidRate[0] / 0.5, label: "목표" }]} />
        <Gauge label="평균 활성지수" value={C.gauges.avgScore} display={String(Math.round(C.gauges.avgScore * 100))} sub={`30일 안에 들어온 ${C.active30}명 평균`}
               tone={toneOf(C.gauges.avgScore * 100, C.targets.avgScore[0], C.targets.avgScore[1])} marks={[{ at: C.targets.avgScore[0] / 100, label: "목표" }]} />
      </div>

      <div className="in-kpis">
        <Kpi label="한 달 서버 · 운영비" v={won(K.month)} how={`${K.basis} × 환율 ${ins.settings.fx.toLocaleString()} + 고정비 ${won(K.fixedKRW)}`} />
        <Kpi label="그중 고정비" v={won(K.fixedAll)} how="회원이 늘어도 그대로 — 요금제 · 좌석 · 서버 기본료" />
        <Kpi label="활성 계정당 월 비용" v={won(K.perActive)} how={`한 달 비용 ÷ 30일 안에 들어온 ${C.active30}명`} />
        <Kpi label="수업 1회당 비용" v={C.sessions30 ? won(K.perSession) : "—"} how={`한 달 비용 ÷ 최근 30일 수업 ${C.sessions30.toLocaleString()}회`} />
        <Kpi label="최근 30일 매출 (추정)" v={won(R.r30)} how={`판매 이용권 ${R.sales30}건 × 가격표${R.estimated ? ` (학생 수 추정 ${R.estimated}건)` : ""}${R.feeRate ? ` − 수수료 ${(R.feeRate * 100).toFixed(1)}%` : ""}`} />
        <Kpi label="다음 30일 예상 매출" v={`${wonS(R.forecastLow)} ~ ${wonS(R.forecastHigh)}`} how={`신규 ${won(R.fNew)} + 갱신 ${won(R.fRenew)}`} tone={R.forecast >= K.month ? "good" : "bad"} />
      </div>
      </>)}

      <div className="pf-grid">
        {sec === "rev" && (<>
        <section className="pf-card wide">
          <h2>이번 달 매출 {R.target ? "· 목표" : ""} <small>{R.target ? `목표 ${won(R.target)} · 오늘까지 ${won(R.month)} · 이대로면 월말 ${won(R.pace)}` : "누적 · 월 매출 목표를 정하면 목표선이 생깁니다"}</small></h2>
          <Chart ariaLabel="이번 달 누적 매출" fmt={wonS}
                 labels={Array.from({ length: R.dim }, (_, d) => `${d + 1}일`)}
                 series={[
                   { name: "누적 매출", values: R.cumulative, area: true },
                   ...(R.target ? [{ name: "목표 페이스", values: Array.from({ length: R.dim }, (_, d) => ((R.target ?? 0) * (d + 1)) / R.dim), dashed: true, color: 2 as const }] : []),
                 ]}
                 refLine={{ value: K.month, label: `한 달 비용 ${wonS(K.month)}` }} />
        </section>

        </>)}
        {sec === "cost" && (<>
        <section className="pf-card">
          <h2>비용 구조 <small>한 달 · 고정비 / 변동비</small></h2>
          <Split fmt={wonS} parts={[
            { label: "고정비", value: K.fixedAll, color: 1, note: "회원 수와 무관" },
            { label: "변동비", value: K.variableAll, color: 2, note: "사용량에 비례" },
          ]} />
          <div className="in-gap" />
          <Bars fmt={wonS} rows={K.parts.slice(0, 10).map((p) => ({ label: p.label.replace(/^Vercel · /, "Vercel ").replace(/^AWS · (AWS )?/, "AWS "), value: p.krw }))} />
        </section>

        <section className="pf-card">
          <h2>월별 비용 <small>AWS(청구서) + Vercel(자동) · 이번 달은 월말 추정</small></h2>
          {K.monthsCost.length ? (
            <Chart ariaLabel="월별 비용" kind="line" fmt={wonS}
                   labels={K.monthsCost.map((m) => `${Number(m.m.slice(5))}월${m.partial ? "(추정)" : ""}`)}
                   series={[
                     { name: "합계", values: K.monthsCost.map((m) => m.aws + m.vercel), area: true },
                     { name: "AWS", values: K.monthsCost.map((m) => m.aws), color: 2 },
                     { name: "Vercel", values: K.monthsCost.map((m) => m.vercel), color: 3 },
                   ]} height={170} />
          ) : <div className="ed-empty">월별 비용 자료가 없습니다 (요청서를 올리면 생깁니다)</div>}
          <h2 className="mt">Vercel 하루 비용 <small>이번 달 · USD</small></h2>
          {Object.keys(K.byDay).length ? (
            <Chart ariaLabel="Vercel 하루 비용" kind="bar" height={120} fmt={(v) => `$${v.toFixed(2)}`}
                   labels={Object.keys(K.byDay).sort().map((d) => `${d.slice(5, 7)}.${d.slice(8, 10)}`)}
                   series={[{ name: "비용", values: Object.keys(K.byDay).sort().map((d) => K.byDay[d]), color: 1 }]} />
          ) : <div className="ed-empty">이번 달 Vercel 비용 자료가 없습니다</div>}
        </section>

        </>)}
        {sec === "fc" && (<>
        {U && (
          <section className="pf-card wide">
            <h2>사용량에 따른 비용 예측 <small>활성 회원이 늘면 · 고정비 그대로 + 변동비(활성 1명당 {won(U.base.variablePerActive)}) + 서버 증설(활성 {U.cap.activeLimit.toLocaleString()}명마다 ${U.cap.stepUSD}, 가정)</small></h2>
            <div className="in-two">
              <Chart ariaLabel="활성 회원 수에 따른 월 비용" fmt={wonS}
                     labels={SCALE.map((k) => `${Math.round(U.active * k).toLocaleString()}명`)}
                     series={[
                       { name: "한 달 비용", values: SCALE.map((k) => costAt(Math.round(U.active * k), U.base, U.cap)), area: true },
                       { name: "그중 고정비", values: SCALE.map(() => U.base.fixed), dashed: true, color: 4 },
                     ]} height={190} />
              <div className="pf-table">
                <div className="pf-tr hd sc"><span>활성 회원</span><span>한 달 비용</span><span>회원 1명당</span></div>
                {SCALE.map((k) => { const n = Math.max(1, Math.round(U.active * k)), c = costAt(n, U.base, U.cap); return (
                  <div key={k} className={`pf-tr sc${k === 1 ? " now" : ""}`}><span>{n.toLocaleString()}명{k === 1 ? " (지금)" : ` (×${k})`}</span><span className="num">{wonS(c)}</span><span className="num">{won(c / n)}</span></div>
                ); })}
              </div>
            </div>
            <p className="pf-note">회원이 늘수록 1명당 비용이 내려가는 구조인지(규모의 경제) 보는 표입니다. 서버 증설 기준은 「설정」에서 바꿀 수 있습니다.</p>
          </section>
        )}

        </>)}
        {sec === "rev" && (<>
        <section className="pf-card">
          <h2>예상 손익 <small>다음 30일</small></h2>
          <div className="in-pl">
            <PL label="예상 매출" v={R.forecast} max={Math.max(R.forecast, K.month, 1)} tone="good" />
            <PL label="비용" v={K.month} max={Math.max(R.forecast, K.month, 1)} tone="bad" />
            <div className={`in-pl-sum ${R.profit >= 0 ? "good" : "bad"}`}>{R.profit >= 0 ? "남음" : "모자람"} {won(Math.abs(R.profit))}</div>
          </div>
          <p className="pf-note">월 반복 매출로 환산하면 {won(R.mrr)}.</p>
        </section>
        <section className="pf-card">
          <h2>예상 매출 — 어떻게 셌나</h2>
          <div className="in-steps">
            <Step k="하루 평균 가입" v={`${R.signupsPerDay.toFixed(1)}명`} note="최근 4주" />
            <Step k="가입 → 구매" v={pct(R.conv)} note="최근 90일" />
            <Step k="평균 판매가" v={won(R.avgPrice)} note="최근 90일" />
            <Step k="신규 매출" v={won(R.fNew)} strong />
            <Step k="갱신 매출" v={won(R.fRenew)} note={`만료 ${R.ending}건 × ${ins.settings.renewPct}%`} strong />
            <Step k="다음 30일" v={won(R.forecast)} note={`${wonS(R.forecastLow)} ~ ${wonS(R.forecastHigh)}`} strong />
          </div>
        </section>

        </>)}
        {sec === "sum" && (<>
        <section className="pf-card wide">
          <h2>특이사항 <small>{C.anomalies.length}건 · 자동 감지</small></h2>
          {C.anomalies.length === 0 ? <div className="ed-empty">눈에 띄는 변화가 없습니다</div> : (
            <div className="in-anoms">
              {C.anomalies.map((a, i) => (
                <div key={i} className={`in-anom ${a.level}`}>
                  <i>{a.level === "high" ? "!" : a.level === "mid" ? "▲" : "i"}</i>
                  <span title={a.detail}><b>{a.title}</b></span>
                  <em>{a.kind === "usage" ? "이용" : a.kind === "cost" ? "비용" : a.kind === "account" ? "회원" : "데이터"}</em>
                </div>
              ))}
            </div>
          )}
        </section>
        </>)}
      </div>
      <p className="pf-note">내부 계정(설정 › 고객 데이터에서 정한 우리 팀 · 테스트)은 모든 계산에서 뺍니다. 돈은 원 기준이고 Vercel 은 설정 환율로 바꿉니다.</p>
      {setOpen && raw && <SettingsModal ins={ins} raw={raw} web={web} onClose={() => setSetOpen(false)} onRefresh={() => void load(true)} busy={busy}
        onSaved={(s, reload) => { setIns({ ...ins, settings: s }); show("저장했습니다 — 다시 계산했습니다"); if (reload) void load(); }} />}
      {toast}
    </div>
  );
}

// ── 그림 조각 ──────────────────────────────────────────────────────
const Kpi = ({ label, v, how, tone }: { label: string; v: string; how: string; tone?: "good" | "bad" }) => (
  <div className={`in-kpi${tone ? ` ${tone}` : ""}`} title={how}><span>{label}</span><b><Num v={v} k={`k:${label}`} /></b><small>{how}</small></div>
);
const Step = ({ k, v, note, strong }: { k: string; v: string; note?: string; strong?: boolean }) => (
  <div className={`in-step${strong ? " strong" : ""}`}><span>{k}</span><b>{v}</b>{note && <small>{note}</small>}</div>
);
function PL({ label, v, max, tone }: { label: string; v: number; max: number; tone: "good" | "bad" }) {
  return <div className={`in-plr ${tone}`}><span>{label}</span><i><b style={{ width: `${(v / max) * 100}%` }} /></i><em>{wonS(v)}</em></div>;
}
// ── 설정 (관리자) ──────────────────────────────────────────────────
function SettingsModal({ ins, raw, web, onClose, onSaved, onRefresh, busy }: { ins: Ins; raw: Raw; web: WebProj[]; onClose: () => void; onSaved: (s: Settings, reload?: boolean) => void; onRefresh: () => void; busy: boolean }) {
  const [s, setS] = useState<Settings>(() => JSON.parse(JSON.stringify(ins.settings)));
  const [msg, setMsg] = useState("");
  const [saving, setSaving] = useState(false);
  const [imp, setImp] = useState<ImportResult | null>(null);
  const today = new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10);
  const onFile = async (f: File) => {
    try { setImp(importRequestForm(readXlsx(await f.arrayBuffer()), raw.kits, today)); setMsg(""); }
    catch (e) { setMsg(e instanceof Error ? e.message : "엑셀을 읽지 못했습니다"); }
  };
  const applyImport = async () => {
    if (!imp) return;
    setSaving(true);
    try {
      const r = await api<{ settings: Settings }>("/api/ed/platform/insights", { method: "PUT", body: imp.settings });
      // 내부 계정 규칙은 지금 규칙에 더한다(바꾸지 않는다) — 예시 줄에 있던 기존 도메인이 빠지지 않게
      const cur = raw.internal, u = (a: string[] = [], b: string[] = []) => Array.from(new Set([...a, ...b]));
      await api("/api/ed/platform/internal", { method: "PUT", body: {
        domains: u(cur.domains, imp.internal.domains), schools: u(cur.schools, imp.internal.schools),
        names: u(cur.names, imp.internal.names), prefixes: u(cur.prefixes, imp.internal.prefixes) } });
      onSaved(r.settings, true); onClose();
    } catch (e) { setMsg(e instanceof Error ? e.message : "저장하지 못했습니다"); }
    finally { setSaving(false); }
  };
  const T: Targets = { costRatio: [0.5, 1], activeRate: [0.4, 0.2], paidRate: [0.15, 0.05], avgScore: [60, 25], revenueMonthly: null, ...(s.targets ?? {}) };
  const setT = (patch: Partial<Targets>) => setS({ ...s, targets: { ...T, ...patch } });
  const setRow = (i: number, patch: Partial<PriceRow>) => setS({ ...s, priceRows: (s.priceRows ?? []).map((r, j) => (j === i ? { ...r, ...patch } : r)) });
  // 가격을 넣을 플랜 — 실제 이용권에 나오는 플랜 이름(무료 제외) + 이미 넣은 것
  const plans = useMemo(() => {
    const m = new Map<string, { n: number; sale: boolean }>();
    for (const p of raw.passes) {
      if (p.kind === "free") continue;
      const r = m.get(p.plan) ?? { n: 0, sale: false };
      r.n++; if (p.source === "purchase" || (p.source === "admin_grant" && p.kind === "paid")) r.sale = true;
      m.set(p.plan, r);
    }
    for (const k of Object.keys(s.prices)) if (!m.has(k)) m.set(k, { n: 0, sale: true });
    return Array.from(m.entries()).sort((a, b) => b[1].n - a[1].n);
  }, [raw.passes, s.prices]);
  const projects = useMemo(() => {
    const names = new Set<string>([...Object.keys(ins.cost.prev?.byProject ?? {}), ...Object.keys(ins.cost.mtd?.byProject ?? {}), ...web.map((w) => w.name), ...Object.keys(s.contentMap)]);
    names.delete("팀 공통"); names.delete("teamboard-aiot");
    return Array.from(names).sort();
  }, [ins.cost, web, s.contentMap]);
  const kits = raw.kits.filter((k) => k.published || k.sAll > 0 || raw.passes.some((p) => p.kitId === k.id));
  const setFixed = (i: number, patch: Partial<FixedCost>) => setS({ ...s, fixed: s.fixed.map((f, j) => (j === i ? { ...f, ...patch } : f)) });
  const save = async () => {
    setSaving(true);
    try { const r = await api<{ settings: Settings }>("/api/ed/platform/insights", { method: "PUT", body: s }); onSaved(r.settings); onClose(); }
    catch (e) { setMsg(e instanceof Error ? e.message : "저장하지 못했습니다"); }
    finally { setSaving(false); }
  };
  return (
    <Modal onClose={onClose} label="운영 분석 설정" width={640}>
      <div className="pf-key in-set">
        <h2>비용 · 매출 설정</h2>
        <p className="st">Vercel 비용은 매일 새벽 4시에 자동으로 들어옵니다. 지금 바로 받으려면 <button type="button" className="ed-btn sm" disabled={busy} onClick={onRefresh}>{busy ? "가져오는 중" : "비용 새로 가져오기"}</button></p>
        <div className="in-import">
          <b>요청서 엑셀로 한 번에 넣기</b>
          <span>「운영 분석 필요 자료 요청서」를 채운 파일을 올리면 가격표 · 비용 · 콘텐츠 연결 · 목표 · 내부 계정이 채워집니다.</span>
          <input type="file" accept=".xlsx" aria-label="요청서 엑셀" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void onFile(f); }} />
          {imp && (
            <div className="in-imp-res">
              <ul>{imp.summary.map((t) => <li key={t}>{t}</li>)}</ul>
              {imp.warnings.length > 0 && <ul className="warn">{imp.warnings.map((t) => <li key={t}>{t}</li>)}</ul>}
              <button type="button" className="ed-btn pri" disabled={saving} onClick={() => void applyImport()}>{saving ? "넣는 중" : "이대로 넣기"}</button>
            </div>
          )}
        </div>
        {(s.priceRows ?? []).length > 0 && (
          <>
            <h3>가격표 <small>기간 × 학생 수 · 판매가(원) · 매출로 볼 비율</small></h3>
            {(s.priceRows ?? []).map((r, i) => (
              <label key={`${r.name}${i}`} className="in-row"><span>{r.name}{r.free ? <small>무료</small> : null}</span>
                <input className="ed-input" type="number" min={0} value={r.price} onChange={(e) => setRow(i, { price: Number(e.target.value) || 0 })} /><em>원</em></label>
            ))}
            <div className="in-row"><span>수수료 (카페24 · 결제, %)</span>
              <div className="in-pair">
                <input className="ed-input" type="number" min={0} step={0.1} value={s.fees?.cafe24 ?? ""} placeholder="카페24" onChange={(e) => setS({ ...s, fees: { cafe24: e.target.value === "" ? null : Number(e.target.value), pg: s.fees?.pg ?? null } })} />
                <input className="ed-input" type="number" min={0} step={0.1} value={s.fees?.pg ?? ""} placeholder="결제" onChange={(e) => setS({ ...s, fees: { cafe24: s.fees?.cafe24 ?? null, pg: e.target.value === "" ? null : Number(e.target.value) } })} />
              </div><em>%</em></div>
          </>
        )}
        <label className="in-row"><span>키트 1개 원가 <small>부품 · 조립 · 배송 — 키트 마진에 씀</small></span>
          <input className="ed-input" type="number" min={0} inputMode="numeric" value={s.kitCost ?? ""} placeholder="모름"
                 onChange={(e) => setS({ ...s, kitCost: e.target.value === "" ? null : Number(e.target.value) || 0 })} /><em>원</em></label>
        <h3>플랜 이름별 가격 <small>가격표에 없는 플랜만 (판매가 · 원)</small></h3>
        {plans.map(([plan, info]) => (
          <label key={plan} className="in-row"><span>{plan || "키트 구매 (플랜 없음)"} <small>이용권 {info.n}개</small></span>
            <input className="ed-input" type="number" min={0} inputMode="numeric" value={s.prices[plan] ?? ""} placeholder="0"
                   onChange={(e) => setS({ ...s, prices: { ...s.prices, [plan]: Number(e.target.value) || 0 } })} /><em>원</em></label>
        ))}
        <label className="in-check"><input type="checkbox" checked={s.adminGrantIsSale} onChange={(e) => setS({ ...s, adminGrantIsSale: e.target.checked })} />
          관리자가 지급한 유료 이용권도 매출로 셈 (기관 계약을 관리자가 넣어 주는 경우)</label>
        <label className="in-row"><span>만료 후 다시 사는 비율</span>
          <input className="ed-input" type="number" min={0} max={100} value={s.renewPct} onChange={(e) => setS({ ...s, renewPct: Number(e.target.value) || 0 })} /><em>%</em></label>

        <label className="in-row"><span>서버 증설 기준 (활성 회원 · 명마다)</span>
          <input className="ed-input" type="number" min={10} value={s.capacity?.activeLimit ?? 500} onChange={(e) => setS({ ...s, capacity: { activeLimit: Number(e.target.value) || 500, stepUSD: s.capacity?.stepUSD ?? 30 } })} /><em>명</em></label>
        <label className="in-row"><span>증설 한 번에 늘어나는 월 비용</span>
          <input className="ed-input" type="number" min={0} value={s.capacity?.stepUSD ?? 30} onChange={(e) => setS({ ...s, capacity: { activeLimit: s.capacity?.activeLimit ?? 500, stepUSD: Number(e.target.value) || 0 } })} /><em>$</em></label>
        <h3>매달 나가는 비용 <small>Vercel 은 자동. AWS(RDS · EC2 · 전송) · 도메인 등을 넣으세요</small></h3>
        {s.fixed.map((f, i) => (
          <div key={i} className="in-fixed">
            <input className="ed-input" value={f.name} placeholder="이름 (예: AWS RDS)" onChange={(e) => setFixed(i, { name: e.target.value })} aria-label="비용 이름" />
            <input className="ed-input" type="number" min={0} value={f.amount || ""} placeholder="금액" onChange={(e) => setFixed(i, { amount: Number(e.target.value) || 0 })} aria-label="금액" />
            <select className="ed-input" value={f.currency} onChange={(e) => setFixed(i, { currency: e.target.value as "KRW" | "USD" })} aria-label="통화"><option value="KRW">원</option><option value="USD">USD</option></select>
            <select className="ed-input" value={f.group} onChange={(e) => setFixed(i, { group: e.target.value as "aws" | "other" })} aria-label="구분"><option value="aws">AWS</option><option value="other">기타</option></select>
            <button type="button" className="ed-btn sm" onClick={() => setS({ ...s, fixed: s.fixed.filter((_, j) => j !== i) })} aria-label="빼기">빼기</button>
          </div>
        ))}
        <button type="button" className="ed-btn sm" onClick={() => setS({ ...s, fixed: [...s.fixed, { name: "", amount: 0, currency: "USD", group: "aws" }] })}>+ 비용 줄 더하기</button>
        <label className="in-row"><span>환율 (1 USD)</span>
          <input className="ed-input" type="number" min={100} value={s.fx} onChange={(e) => setS({ ...s, fx: Number(e.target.value) || 1400 })} /><em>원</em></label>

        <h3>목표 · 기준 <small>게이지 색 기준 (좋음 / 나쁨)</small></h3>
        {([["costRatio", "원가율 (%, 낮을수록 좋음)", 100], ["activeRate", "7일 활성 비율 (%)", 100], ["paidRate", "유료 비율 (%)", 100], ["avgScore", "평균 활성지수 (점)", 1]] as const).map(([k, label, mul]) => (
          <div key={k} className="in-row"><span>{label}</span>
            <div className="in-pair">
              <input className="ed-input" type="number" value={Math.round(T[k][0] * mul * 10) / 10} aria-label={`${label} 좋음`} onChange={(e) => setT({ [k]: [Number(e.target.value) / mul, T[k][1]] } as Partial<Targets>)} />
              <input className="ed-input" type="number" value={Math.round(T[k][1] * mul * 10) / 10} aria-label={`${label} 나쁨`} onChange={(e) => setT({ [k]: [T[k][0], Number(e.target.value) / mul] } as Partial<Targets>)} />
            </div><em /></div>
        ))}
        <label className="in-row"><span>월 매출 목표 (비우면 게이지 없음)</span>
          <input className="ed-input" type="number" min={0} value={T.revenueMonthly ?? ""} onChange={(e) => setT({ revenueMonthly: e.target.value === "" ? null : Number(e.target.value) })} /><em>원</em></label>

        <h3>콘텐츠 연결 <small>Vercel 프로젝트 비용을 어느 키트(콘텐츠) 원가로 볼지</small></h3>
        {projects.map((p) => (
          <label key={p} className="in-row"><span>{p}</span>
            <select className="ed-input" value={s.contentMap[p]?.[0] ?? ""} onChange={(e) => setS({ ...s, contentMap: { ...s.contentMap, [p]: e.target.value !== "" ? [Number(e.target.value)] : [] } })}>
              <option value="">연결 안 함 (웹 콘텐츠로 따로)</option>
              <option value="0">공통 (플랫폼 전체 공통비로 나눔)</option>
              {kits.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}
            </select></label>
        ))}
        {projects.length === 0 && <p className="st">Vercel 비용 · 방문 자료가 들어오면 프로젝트가 나타납니다.</p>}
        <div className="in-actions">
          <button type="button" className="ed-btn" onClick={onClose}>닫기</button>
          <button type="button" className="ed-btn pri" disabled={saving} onClick={() => void save()}>{saving ? "저장 중" : "저장하고 다시 계산"}</button>
        </div>
        {msg && <p className="st">{msg}</p>}
      </div>
    </Modal>
  );
}
