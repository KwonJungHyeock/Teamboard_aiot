"use client";

// 플랫폼 현황 (/v3/platform, 0054) — 에듀이노 플랫폼(AWS) 고객 · 이용권 · 활성지수를 한 화면에서 본다.
//   데이터: 플랫폼 쪽 수집기가 하루 한 번 보낸 묶음. 여기서는 읽기만 한다(원본은 플랫폼 RDS)
//   보기: 모두. 이메일은 관리자만 전체로 보인다
//   관리자: 데이터 올리기(묶음 파일) · 수집 키 만들기. 내려받기 양식은 따로 정한다
import { shortKit } from "@/lib/platform-map";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  LOGIN_METHODS, PASS_STATE_LABEL, TIER_LABEL, classScore, classTier, inLast7, internalReason, isInternal, isPaid, levelLabel, passLive, passState,
  sourceLabel, summarize, typeLabel, userScore, userTier,
  type ClassTier, type PassState, type PfClass, type PfDay, type PfInternal, type PfKit, type PfPass, type PfUser,
} from "@/lib/platform-words";
import { api, Drawer, Modal, Seg, useToast } from "../ui";
import { Chart, Num, Term } from "../charts";
import { GLOSS } from "@/lib/platform-glossary";
import { Glossary } from "../platform-help";

interface Imp { id: number; takenAt: string; source: string; receivedAt: string; receivedBy: string | null; counts: Record<string, number>; totals: Record<string, number> }
interface View {
  latest: (Imp & { extra: { inquiries?: { total: number; open: number }; quality?: { openSessions: number; longSessions: number; medianMinutes: number | null } } }) | null;
  prev: Imp | null; baseFrom?: string | null; imports: Imp[];
  users: PfUser[]; passes: PfPass[]; classes: PfClass[]; kits: PfKit[]; daily: PfDay[]; dailyCustomer?: PfDay[]; activityOk?: boolean;
  prevScore: { c: Record<number, number>; u: Record<number, number> };
  consults: Record<number, { id: number; customer: string; receivedOn: string; status: string }[]>;
  me: { admin: boolean; canConsult: boolean };
  key: { prefix: string; createdAt: string; lastUsedAt: string | null } | null;
  internal: PfInternal;
  /** 화면에서 덧붙인다 — 내부 계정을 뺄 때 쓰는 기준(안 빼면 빈 기준) */
  cfg: PfInternal;
}
const NONE: PfInternal = { domains: [], ids: [] };
const HIDE_KEY = "pf:hideInternal";
type Tab = "over" | "people" | "passes" | "classes" | "web";

const DAY = 86_400_000;
const kst = (iso: string) => new Date(Date.parse(iso) + 9 * 3_600_000).toISOString();
const md = (iso: string | null) => (iso ? `${kst(iso).slice(5, 7)}.${kst(iso).slice(8, 10)}` : "—");
const ymd = (iso: string | null) => (iso ? kst(iso).slice(0, 10).replace(/-/g, ".") : "—");
const mdhm = (iso: string) => `${md(iso)} ${kst(iso).slice(11, 16)}`;
const ago = (iso: string | null, now: number) => {
  if (!iso) return "없음";
  const d = Math.floor((now - Date.parse(iso)) / DAY);
  return d <= 0 ? "오늘" : d === 1 ? "어제" : d < 30 ? `${d}일 전` : d < 365 ? `${Math.floor(d / 30)}달 전` : `${Math.floor(d / 365)}년 전`;
};
const dday = (iso: string | null, now: number) => {
  if (!iso) return "";
  const d = Math.ceil((Date.parse(iso) - now) / DAY);
  return d < 0 ? `${-d}일 지남` : d === 0 ? "오늘" : `D-${d}`;
};
const n = (v: number) => v.toLocaleString("ko-KR");
/** 가입 무료권처럼 키트를 시작할 때 고르는 이용권은 키트 번호가 없다 */
const kitLabel = (m: Map<number, string>, id: number) => (id ? m.get(id) ?? `키트 ${id}` : "키트 고르기 전");

export default function Platform() {
  const [raw, setRaw] = useState<Omit<View, "cfg"> | null>(null);
  const [hide, setHide] = useState(true);
  useEffect(() => { try { if (localStorage.getItem(HIDE_KEY) === "0") setHide(false); } catch { /* 저장소 없음 */ } }, []);
  // 내부 계정을 뺄 때는 날짜별 숫자도 고객만(서버가 센 dailyCustomer)으로
  const v = useMemo<View | null>(() => (raw ? { ...raw, cfg: hide ? raw.internal : NONE, daily: hide ? (raw.dailyCustomer ?? raw.daily) : raw.daily } : null), [raw, hide]);
  const [intOpen, setIntOpen] = useState(false);
  const [err, setErr] = useState("");
  const [tab, setTab] = useState<Tab>("over");
  // 요약 흐름판에서 노드를 누르고 오면 그 탭으로(?tab=people …)
  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get("tab");
    if (t === "people" || t === "passes" || t === "classes" || t === "web") setTab(t);
  }, []);
  const [open, setOpen] = useState<number | null>(null);
  const [keyOpen, setKeyOpen] = useState(false);
  const [toast, show] = useToast();
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try { setRaw(await api<Omit<View, "cfg">>("/api/ed/platform")); setErr(""); }
    catch (e) { setErr(e instanceof Error ? e.message : "불러오지 못했습니다"); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const upload = async (f: File) => {
    show("올리는 중");
    const r = await fetch("/api/ed/platform/ingest", { method: "POST", body: f });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) { show(d.error ?? "올리지 못했습니다"); return; }
    show(`받았습니다 · 회원 ${n(d.counts.users)} · 이용권 ${n(d.counts.passes)} · 클래스 ${n(d.counts.classes)}`);
    void load();
  };

  if (err) return <div className="ed-page pf lin"><h1 className="ed-h1">회원 · 이용</h1><div className="ed-err">{err}</div></div>;
  if (!v) return <div className="ed-page pf lin"><h1 className="ed-h1">회원 · 이용</h1><div className="ed-empty">불러오는 중</div></div>;

  const adminBar = v.me.admin && (
    <div className="pf-admin">
      <input ref={fileRef} type="file" accept=".json,.gz,application/json,application/gzip" hidden
             onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void upload(f); }} />
      <button type="button" className="ed-btn sm" onClick={() => fileRef.current?.click()}>데이터 올리기</button>
      <button type="button" className="ed-btn sm" onClick={() => setIntOpen(true)}>내부 계정</button>
      <button type="button" className="ed-btn sm" onClick={() => setKeyOpen(true)}>수집 키{v.key ? "" : " 만들기"}</button>
    </div>
  );
  const internalN = v.users.filter((u) => !u.deletedAt && isInternal(u, v.internal)).length;
  const toggleHide = () => { const h = !hide; setHide(h); try { localStorage.setItem(HIDE_KEY, h ? "1" : "0"); } catch { /* 저장소 없음 */ } };

  if (!v.latest) {
    return (
      <div className="ed-page pf lin">
        <div className="pf-head"><h1 className="ed-h1">회원 · 이용</h1><span className="pf-sp" />{adminBar}</div>
        <div className="pf-empty">
          <b>아직 받은 플랫폼 데이터가 없습니다.</b>
          <p>플랫폼(AWS) 쪽 수집기가 하루 한 번 회원 · 이용권 · 수업 숫자를 보내면 여기에 나타납니다.</p>
          {v.me.admin ? <p>관리자는 「수집 키」를 만들어 수집기에 넣거나, 수집 파일을 「데이터 올리기」로 바로 넣을 수 있습니다.</p>
                      : <p>관리자가 수집기를 연결하면 바로 보입니다.</p>}
        </div>
        <h2 className="pf-sec">웹 방문</h2>
        <Web admin={v.me.admin} />
        {keyOpen && <KeyModal v={v} onClose={() => setKeyOpen(false)} onMade={load} />}
        {toast}
      </div>
    );
  }

  const now = Date.parse(v.latest.takenAt);
  const staleDays = Math.floor((Date.now() - now) / DAY);
  return (
    <div className="ed-page pf lin">
      <div className="pf-head">
        <h1 className="ed-h1">회원 · 이용</h1>
        <span className="pf-when" title={`받은 때 ${mdhm(v.latest.receivedAt)}${v.latest.receivedBy ? ` · ${v.latest.receivedBy}` : ""}`}>
          {mdhm(v.latest.takenAt)} 기준 · {v.latest.source === "collector" ? "수집기" : "올린 파일"}
        </span>
        <span className="pf-sp" />
        {internalN > 0 && (
          <label className="pf-hide" title="우리 팀 · 테스트 계정(관리자가 정함)을 숫자와 목록에서 뺍니다">
            <input type="checkbox" checked={hide} onChange={toggleHide} /> 내부 계정 {internalN}명 빼기
          </label>
        )}
        <Glossary />
        {adminBar}
      </div>
      {staleDays >= 2 && <div className="pf-stale" role="status">데이터가 {staleDays}일 지났습니다. 플랫폼 쪽 수집기가 돌고 있는지 확인하세요.</div>}
      <Seg<Tab> value={tab} onChange={setTab} options={[
        { v: "over", label: "추이" }, { v: "people", label: "회원", n: v.users.filter((u) => !u.deletedAt && !isInternal(u, v.cfg)).length },
        { v: "passes", label: "이용권" }, { v: "classes", label: "수업" }, { v: "web", label: "방문" },
      ]} />
      {tab === "over" && <Overview v={v} now={now} onTab={setTab} />}
      {tab === "people" && <People v={v} now={now} onOpen={setOpen} />}
      {tab === "passes" && <Passes v={v} now={now} onOpen={setOpen} />}
      {tab === "classes" && <Classes v={v} now={now} onOpen={setOpen} />}
      {tab === "web" && <Web admin={v.me.admin} />}

      {open !== null && <Person v={v} id={open} now={now} onClose={() => setOpen(null)} onChanged={load} />}
      {keyOpen && <KeyModal v={v} onClose={() => setKeyOpen(false)} onMade={load} />}
      {intOpen && <InternalModal v={v} onClose={() => setIntOpen(false)} onSaved={load} />}
      {toast}
    </div>
  );
}

// ── 공통 계산 ─────────────────────────────────────────────────────
function useDerived(v: View, now: number) {
  return useMemo(() => {
    const people = v.users.filter((u) => !u.deletedAt && !isInternal(u, v.cfg));
    const kitName = new Map(v.kits.map((k) => [k.id, k.name]));
    const userById = new Map(v.users.map((u) => [u.id, u]));
    const passByUser = new Map<number, PfPass[]>();
    for (const p of v.passes) passByUser.set(p.userId, [...(passByUser.get(p.userId) ?? []), p]);
    const score = new Map(people.map((u) => [u.id, userScore(u, now)]));
    return { people, kitName, userById, passByUser, score };
  }, [v, now]);
}

function Delta({ now, prev, good = "up" }: { now: number; prev: number | undefined; good?: "up" | "down" }) {
  if (prev === undefined || prev === now) return null;
  const d = now - prev, up = d > 0;
  return <em className={`pf-d ${(up ? good === "up" : good === "down") ? "good" : "bad"}`}>{up ? "▲" : "▼"} {Math.abs(d)}</em>;
}

function Bars({ data, unit, h = 120 }: { data: { k: string; label: string; v: number; tip?: string }[]; unit: string; h?: number }) {
  const max = Math.max(1, ...data.map((d) => d.v));
  const every = Math.ceil(data.length / 8);
  return (
    <div className="pf-bars" style={{ height: h }} role="img" aria-label={data.map((d) => `${d.label} ${d.v}${unit}`).join(", ")}>
      {data.map((d, i) => (
        <div key={d.k} className="pf-bar" title={d.tip ?? `${d.label} · ${d.v}${unit}`}>
          <span className="v">{d.v > 0 && (data.length <= 16 || d.v === max) ? d.v : ""}</span>
          <i style={{ height: `${(d.v / max) * 100}%` }} />
          <small>{i === data.length - 1 || (i % every === 0 && data.length - 1 - i >= every) ? d.label : ""}</small>
        </div>
      ))}
    </div>
  );
}

function HBars({ rows }: { rows: { label: string; v: number }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.v));
  const total = rows.reduce((a, r) => a + r.v, 0) || 1;
  return (
    <div className="pf-hbars">
      {[...rows].sort((a, b) => b.v - a.v).map((r) => (
        <div key={r.label} className="pf-hbar">
          <span>{r.label}</span>
          <i><b style={{ width: `${(r.v / max) * 100}%` }} /></i>
          <em>{n(r.v)}<small> · {Math.round((r.v / total) * 100)}%</small></em>
        </div>
      ))}
    </div>
  );
}

const TierChip = ({ t, score }: { t: ClassTier; score?: number }) => (
  <span className={`pf-tier ${t}`}>{TIER_LABEL[t]}{score !== undefined && <b>{score}</b>}</span>
);
const StateChip = ({ s }: { s: PassState }) => <span className={`pf-st ${s}`}>{PASS_STATE_LABEL[s]}</span>;

type Trend = "signups" | "active" | "passes";
// ── 한눈에 ───────────────────────────────────────────────────────
function Overview({ v, now, onTab }: { v: View; now: number; onTab: (t: Tab) => void }) {
  const { people, score } = useDerived(v, now);
  const [trend, setTrend] = useState<Trend>("signups");
  const T = useMemo(() => summarize(v, v.cfg, now), [v, now]);
  // 지난 수집과 비교 — 저장된 숫자는 내부 계정을 뺀 것이라 뺄 때만 견준다
  const P = v.cfg === v.internal ? v.prev?.totals : undefined;
  // 날짜별 숫자 — 가입 · 이용권은 바로 빠지고, 접속 · 수업은 수집기 새 판(사람별 활동)부터 빠진다
  const inLab = (ok: boolean) => (v.cfg !== v.internal ? "내부 계정 포함" : ok ? "내부 계정 뺌" : "내부 계정 포함");
  const weeks = useMemo(() => {
    const m = new Map<string, number>();
    for (const d of v.daily) {
      const dt = new Date(`${d.d}T00:00:00Z`); const wd = (dt.getUTCDay() + 6) % 7;
      m.set(new Date(dt.getTime() - wd * DAY).toISOString().slice(0, 10), 0);
    }
    for (const u of people) {
      const dt = new Date(`${new Date(Date.parse(u.createdAt) + 9 * 3_600_000).toISOString().slice(0, 10)}T00:00:00Z`); const wd = (dt.getUTCDay() + 6) % 7;
      const k = new Date(dt.getTime() - wd * DAY).toISOString().slice(0, 10);
      if (m.has(k)) m.set(k, (m.get(k) ?? 0) + 1);
    }
    return Array.from(m.entries()).slice(-16).map(([k, val]) => ({ k, label: `${k.slice(5, 7)}.${k.slice(8, 10)}`, v: val, tip: `${k.slice(5, 7)}.${k.slice(8, 10)} 주 · 가입 ${val}명` }));
  }, [v.daily, people]);
  const last30 = v.daily.slice(-30);
  const types = useMemo(() => {
    const m = new Map<string, number>();
    for (const u of people) { const k = typeLabel(u.accountType); m.set(k, (m.get(k) ?? 0) + 1); }
    return Array.from(m.entries()).map(([label, val]) => ({ label, v: val })).sort((a, b) => b.v - a.v);
  }, [people]);
  const methods = useMemo(() => {
    const m = new Map<string, number>();
    for (const u of people) for (const x of u.loginMethods) m.set(LOGIN_METHODS[x] ?? x, (m.get(LOGIN_METHODS[x] ?? x) ?? 0) + 1);
    return Array.from(m.entries()).map(([label, val]) => ({ label, v: val })).sort((a, b) => b.v - a.v);
  }, [people]);
  const funnel = [
    { label: "가입", v: people.length },
    { label: "이용권 받음", v: people.filter((u) => v.passes.some((p) => p.userId === u.id)).length },
    { label: "수업 열어 봄", v: people.filter((u) => u.sAll > 0).length },
    { label: "최근 14일 수업", v: people.filter((u) => u.s14 > 0).length },
  ];
  const drop = people.filter((u) => v.prevScore.u[u.id] !== undefined && v.prevScore.u[u.id] - (score.get(u.id) ?? 0) >= 20).length;
  const q = v.latest!.extra.quality;
  const passHolders = new Map<number, Set<number>>();
  for (const p of v.passes) if (passLive(passState(p, now))) passHolders.set(p.kitId, (passHolders.get(p.kitId) ?? new Set()).add(p.userId));
  const kits = v.kits.filter((k) => k.sAll > 0 || passHolders.has(k.id)).sort((a, b) => b.s30 - a.s30 || (passHolders.get(b.id)?.size ?? 0) - (passHolders.get(a.id)?.size ?? 0));

  // 숫자 줄: 앞 셋은 누르면 아래 그래프가 바뀌고(Plausible 방식), 뒤 셋은 해당 목록으로 간다
  const tile = (label: string, val: number, sub: React.ReactNode, opt: { pick?: Trend; go?: Tab; d?: React.ReactNode; warn?: boolean }) => {
    const g = GLOSS.find((x) => x.term === label);
    const act = opt.pick ? () => setTrend(opt.pick!) : opt.go ? () => onTab(opt.go!) : undefined;
    return (
      <div className={`pf-tile link${opt.warn ? " warn" : ""}${opt.pick && trend === opt.pick ? " on" : ""}`} onClick={act} role="button" tabIndex={0}
           aria-pressed={opt.pick ? trend === opt.pick : undefined}
           onKeyDown={(e) => { if (act && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); act(); } }}>
        <span>{g ? <Term term={label} plain={g.plain} src={g.src} /> : label}{opt.go && <i className="pv-go">↗</i>}</span><b><Num v={n(val)} />{opt.d}</b><small>{sub}</small>
      </div>
    );
  };
  const day = (d: string) => `${d.slice(5, 7)}.${d.slice(8, 10)}`;
  const TR: Record<Trend, { title: string; sub: string; labels: string[]; values: number[]; kind: "line" | "bar"; go: Tab; goLabel: string }> = {
    signups: { title: "주별 가입", sub: "최근 16주 · 내부 계정 뺌", labels: weeks.map((w) => w.label), values: weeks.map((w) => w.v), kind: "bar", go: "people", goLabel: "회원 목록" },
    active: { title: "하루 접속자", sub: `최근 30일 · ${inLab(!!v.activityOk)}`, labels: last30.map((d) => day(d.d)), values: last30.map((d) => d.active), kind: "line", go: "people", goLabel: "회원 목록" },
    passes: { title: "하루 이용권 지급", sub: `최근 30일 · ${inLab(true)}`, labels: last30.map((d) => day(d.d)), values: last30.map((d) => d.passes), kind: "line", go: "passes", goLabel: "이용권 목록" },
  };
  const G = TR[trend];
  return (
    <>
      <section className="pf-card pv-top" aria-label="숫자와 추이">
        <div className="pf-tiles">
          {tile("가입 회원", T.users, `최근 7일 +${T.signups7}명`, { pick: "signups", d: <Delta now={T.users} prev={P?.users} /> })}
          {tile("최근 7일 접속", T.active7, `30일 ${n(T.active30)}명`, { pick: "active", d: <Delta now={T.active7} prev={P?.active7} /> })}
          {tile("이용 중 이용권", T.passLive, `유료 ${n(T.paidLive)}`, { pick: "passes", d: <Delta now={T.passLive} prev={P?.passLive} /> })}
          {tile("2주 안 만료", T.soon, "연장 연락 대상", { go: "passes", warn: T.soon > 0 })}
          {tile("받고 시작 안 함", T.before, "시작 기한 안내 대상", { go: "passes", warn: T.before > 0 })}
          {tile("활발한 회원", T.hot, drop ? `지난주보다 떨어진 회원 ${drop}명` : "활성지수 60 이상", { go: "people", d: <Delta now={T.hot} prev={P?.hot} /> })}
        </div>
        {v.baseFrom && v.cfg === v.internal && (
          <p className="pf-base" role="note">내부 계정 기준을 {mdhm(v.baseFrom)}에 바꿨습니다 — 지금 숫자가 시작점이고, ▲▼ 비교는 다음 수집(매일 새벽 4시)부터 나옵니다.</p>
        )}
        <div className="pv-chart">
          <div className="pv-chart-h"><h2>{G.title}</h2><small>{G.sub}</small>
            <button type="button" className="ed-btn sm gh" onClick={() => onTab(G.go)}>{G.goLabel} 보기</button></div>
          <Chart labels={G.labels} kind={G.kind} height={220} ariaLabel={`${G.title} ${G.sub}`} series={[{ name: G.title, values: G.values, area: true }]} />
        </div>
      </section>

      <div className="pf-grid">
        <section className="pf-card">
          <h2>하루 수업 <small>최근 30일 · {inLab(!!v.activityOk)}</small></h2>
          <Chart labels={last30.map((d) => day(d.d))} kind="bar" height={170} ariaLabel="하루 수업 최근 30일" series={[{ name: "수업", values: last30.map((d) => d.sessions) }]} />
        </section>
        <section className="pf-card">
          <h2>이용 흐름 <small>가입한 회원이 어디까지 왔나</small></h2>
          <div className="pf-funnel">
            {funnel.map((f, i) => (
              <div key={f.label}>
                <span>{f.label}</span>
                <i><b style={{ width: `${(f.v / Math.max(1, funnel[0].v)) * 100}%` }} /></i>
                <em>{n(f.v)}{i > 0 && <small> · {Math.round((f.v / Math.max(1, funnel[0].v)) * 100)}%</small>}</em>
              </div>
            ))}
          </div>
        </section>
        <section className="pf-card">
          <h2>가입 유형</h2>
          <HBars rows={types} />
        </section>
        <section className="pf-card">
          <h2>로그인 방식</h2>
          <HBars rows={methods} />
        </section>
        <section className="pf-card wide">
          <h2>키트별 이용</h2>
          <div className="pf-table">
            <div className="pf-tr hd kit"><span>키트</span><span>이용 중 회원</span><span>7일 수업</span><span>30일 수업</span><span>30일 교사</span></div>
            {kits.map((k) => (
              <div key={k.id} className="pf-tr kit">
                <span className="nm" title={k.name}>{shortKit(k.name)}</span><span>{n(passHolders.get(k.id)?.size ?? 0)}</span>
                <span>{n(k.s7)}</span><span>{n(k.s30)}</span><span>{n(k.teachers30)}</span>
              </div>
            ))}
          </div>
        </section>
      </div>
      {q && (
        <p className="pf-note" title={`종료를 안 누른 수업이 많아(3시간 넘는 수업 ${n(q.longSessions)}회) 하루 수업 시간은 한 수업 3시간까지만 셉니다`}>
          수업 시간 중간값 {q.medianMinutes ?? "—"}분
          {v.latest!.extra.inquiries && ` · 플랫폼 문의 ${v.latest!.extra.inquiries.total}건(답변 대기 ${v.latest!.extra.inquiries.open}건)`}
        </p>
      )}
    </>
  );
}

// ── 고객 ─────────────────────────────────────────────────────────
type PFilter = "all" | "hot" | "warm" | "cold" | "drop" | "new";
type PSort = "score" | "new" | "login";
function People({ v, now, onOpen }: { v: View; now: number; onOpen: (id: number) => void }) {
  const { people, passByUser, score } = useDerived(v, now);
  const [f, setF] = useState<PFilter>("all");
  const [sort, setSort] = useState<PSort>("score");
  const [type, setType] = useState("");
  const [q, setQ] = useState("");
  const drop = (u: PfUser) => v.prevScore.u[u.id] !== undefined && v.prevScore.u[u.id] - (score.get(u.id) ?? 0) >= 20;
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return people.filter((u) => {
      const sc = score.get(u.id) ?? 0;
      if (f === "hot" || f === "warm" || f === "cold") { if (userTier(sc) !== f) return false; }
      if (f === "drop" && !drop(u)) return false;
      if (f === "new" && !inLast7(u.createdAt, now)) return false;
      if (type && u.accountType !== type) return false;
      return !s || [u.name, u.school, u.email].some((x) => x.toLowerCase().includes(s));
    }).sort((a, b) => sort === "new" ? Date.parse(b.createdAt) - Date.parse(a.createdAt)
      : sort === "login" ? (Date.parse(b.lastLoginAt ?? "") || 0) - (Date.parse(a.lastLoginAt ?? "") || 0)
      : (score.get(b.id) ?? 0) - (score.get(a.id) ?? 0) || b.id - a.id);
  }, [people, score, f, sort, type, q, now]); // eslint-disable-line react-hooks/exhaustive-deps
  const count = (t: PFilter) => people.filter((u) => {
    const sc = score.get(u.id) ?? 0;
    return t === "drop" ? drop(u) : t === "new" ? inLast7(u.createdAt, now) : userTier(sc) === t;
  }).length;
  const types = Array.from(new Set(people.map((u) => u.accountType))).filter(Boolean);
  return (
    <>
      <div className="pf-tools">
        <Seg<PFilter> value={f} onChange={setF} options={[
          { v: "all", label: "전체" }, { v: "hot", label: "활발", n: count("hot") }, { v: "warm", label: "보통", n: count("warm") },
          { v: "cold", label: "잠듦", n: count("cold") }, { v: "drop", label: "떨어짐", n: count("drop") }, { v: "new", label: "최근 7일 가입", n: count("new") },
        ]} />
        <select className="ed-input pf-sel" value={type} onChange={(e) => setType(e.target.value)} aria-label="가입 유형">
          <option value="">모든 유형</option>
          {types.map((t) => <option key={t} value={t}>{typeLabel(t)}</option>)}
        </select>
        <select className="ed-input pf-sel" value={sort} onChange={(e) => setSort(e.target.value as PSort)} aria-label="정렬">
          <option value="score">활성지수 높은 순</option><option value="new">최근 가입 순</option><option value="login">최근 접속 순</option>
        </select>
        <input className="ed-input pf-q" value={q} onChange={(e) => setQ(e.target.value)} placeholder="이름 · 학교 · 이메일 찾기" aria-label="회원 찾기" />
      </div>
      <div className="pf-table">
        <div className="pf-tr hd ppl"><span>회원</span><span>학교 · 기관</span><span>가입</span><span>마지막 접속</span><span>이용권</span><span>수업 14일 · 전체</span><span>활성지수</span></div>
        {list.length === 0 && <div className="ed-empty pf-none">맞는 회원이 없습니다</div>}
        {list.map((u) => {
          const sc = score.get(u.id) ?? 0, prev = v.prevScore.u[u.id];
          const ps = (passByUser.get(u.id) ?? []).map((p) => ({ p, s: passState(p, now) }));
          const live = ps.filter((x) => passLive(x.s));
          const worst = ps.find((x) => x.s === "soon") ?? ps.find((x) => x.s === "before") ?? live[0] ?? ps[0];
          const cs = v.consults[u.id];
          return (
            <button key={u.id} type="button" className="pf-tr ppl row" onClick={() => onOpen(u.id)}>
              <span className="who"><b>{u.name || "(이름 없음)"}</b><small>{typeLabel(u.accountType)}{levelLabel(u.schoolLevel) && ` · ${levelLabel(u.schoolLevel)}`}{cs && <em className="pf-cs">상담 {cs.length}</em>}{isInternal(u, v.internal) && <em className="pf-int">내부</em>}</small></span>
              <span className="sc">{u.school || "—"}</span>
              <span className="dt">{ymd(u.createdAt)}</span>
              <span className="dt">{ago(u.lastLoginAt, now)}</span>
              <span>{worst ? <><StateChip s={worst.s} />{live.length > 0 && <small>{live.length}개{live.some((x) => isPaid(x.p)) ? " · 유료" : ""}</small>}</> : <small className="none">없음</small>}</span>
              <span className="num">{u.s14} · {u.sAll}</span>
              <span className="scr"><TierChip t={userTier(sc)} score={sc} />{prev !== undefined && prev !== sc && <em className={`pf-d ${sc > prev ? "good" : "bad"}`}>{sc > prev ? "▲" : "▼"}{Math.abs(sc - prev)}</em>}</span>
            </button>
          );
        })}
      </div>
      <p className="pf-note">활성지수 = 최근성 40(마지막 접속 · 수업) + 최근 14일 수업 40(1회 4점) + 최근 30일 접속 20(1번 2점). 60 이상 활발 · 25 이상 보통. 「떨어짐」은 7일 전보다 20점 넘게 내려간 회원입니다.</p>
    </>
  );
}

// ── 이용권 ───────────────────────────────────────────────────────
function Passes({ v, now, onOpen }: { v: View; now: number; onOpen: (id: number) => void }) {
  const { kitName, userById } = useDerived(v, now);
  const all = useMemo(() => v.passes.map((p) => ({ p, s: passState(p, now), u: userById.get(p.userId) })).filter((x) => x.u && !x.u.deletedAt && !isInternal(x.u, v.cfg)), [v.passes, v.cfg, now, userById]);
  const by = (s: PassState) => all.filter((x) => x.s === s);
  const soon = by("soon").sort((a, b) => Date.parse(a.p.expiresAt!) - Date.parse(b.p.expiresAt!));
  const before = by("before").sort((a, b) => Date.parse(a.p.activateBy!) - Date.parse(b.p.activateBy!));
  const recent = all.filter((x) => x.p.grantedAt && now - Date.parse(x.p.grantedAt) <= 14 * DAY).sort((a, b) => Date.parse(b.p.grantedAt!) - Date.parse(a.p.grantedAt!));
  const plans = useMemo(() => {
    const m = new Map<string, { plan: string; source: string; total: number; live: number }>();
    for (const x of all) {
      const k = `${x.p.plan}|${x.p.source}`;
      const r = m.get(k) ?? { plan: x.p.plan || "(플랜 없음)", source: sourceLabel(x.p.source), total: 0, live: 0 };
      r.total++; if (passLive(x.s)) r.live++; m.set(k, r);
    }
    return Array.from(m.values()).sort((a, b) => b.total - a.total);
  }, [all]);
  const row = (x: (typeof all)[number], right: React.ReactNode) => (
    <button key={x.p.id} type="button" className="pf-tr pas row" onClick={() => onOpen(x.p.userId)}>
      <span className="who"><b>{x.u!.name || "(이름 없음)"}</b><small>{x.u!.school || typeLabel(x.u!.accountType)}</small></span>
      <span className="nm">{kitLabel(kitName, x.p.kitId)}</span>
      <span><small>{x.p.plan || "—"} · {sourceLabel(x.p.source)}</small></span>
      <span className="dt">{right}</span>
    </button>
  );
  const counts: PassState[] = ["live", "soon", "before", "missed", "expired", "ended"];
  return (
    <>
      <div className="pf-chips">{counts.map((s) => <span key={s}><StateChip s={s} /><b>{n(by(s).length)}</b></span>)}</div>
      <div className="pf-grid">
        <section className="pf-card">
          <h2>2주 안 만료 <small>연장 연락 대상</small></h2>
          <div className="pf-table">{soon.length ? soon.map((x) => row(x, <b className="warn">{dday(x.p.expiresAt, now)} · {md(x.p.expiresAt)}</b>)) : <div className="ed-empty pf-none">없습니다</div>}</div>
        </section>
        <section className="pf-card">
          <h2>받고 시작 안 함 <small>시작 기한 안</small></h2>
          <div className="pf-table">{before.length ? before.map((x) => row(x, <>기한 {dday(x.p.activateBy, now)}</>)) : <div className="ed-empty pf-none">없습니다</div>}</div>
        </section>
        <section className="pf-card wide">
          <h2>최근 14일 발급 <small>{recent.length}건</small></h2>
          <div className="pf-table">{recent.length ? recent.map((x) => row(x, <>{md(x.p.grantedAt)} · <StateChip s={x.s} /></>)) : <div className="ed-empty pf-none">없습니다</div>}</div>
        </section>
        <section className="pf-card wide">
          <h2>플랜 · 받은 경로</h2>
          <div className="pf-table">
            <div className="pf-tr hd plan"><span>플랜</span><span>받은 경로</span><span>전체</span><span>이용 중</span></div>
            {plans.map((p) => <div key={`${p.plan}${p.source}`} className="pf-tr plan"><span className="nm">{p.plan}</span><span>{p.source}</span><span>{n(p.total)}</span><span>{n(p.live)}</span></div>)}
          </div>
        </section>
      </div>
    </>
  );
}

// ── 클래스 ───────────────────────────────────────────────────────
function Classes({ v, now, onOpen }: { v: View; now: number; onOpen: (id: number) => void }) {
  const { kitName, userById } = useDerived(v, now);
  const [f, setF] = useState<ClassTier | "all">("all");
  const rows = useMemo(() => v.classes.map((c) => { const s = classScore(c, now); return { c, s, t: classTier(c, s), u: userById.get(c.teacherId) }; })
    .filter((x) => !x.u || !isInternal(x.u, v.cfg)).sort((a, b) => b.s - a.s || (Date.parse(b.c.lastActivityAt ?? "") || 0) - (Date.parse(a.c.lastActivityAt ?? "") || 0)), [v.classes, v.cfg, now, userById]);
  const shown = rows.filter((x) => (f === "all" ? x.t !== "archived" : x.t === f));
  const cnt = (t: ClassTier) => rows.filter((x) => x.t === t).length;
  const loose = v.users.reduce((a, u) => a + u.s14, 0) - v.classes.reduce((a, c) => a + c.s14, 0);
  return (
    <>
      <Seg<ClassTier | "all"> value={f} onChange={setF} options={[
        { v: "all", label: "열린 클래스", n: rows.length - cnt("archived") }, { v: "hot", label: "활발", n: cnt("hot") },
        { v: "warm", label: "보통", n: cnt("warm") }, { v: "cold", label: "잠듦", n: cnt("cold") }, { v: "archived", label: "보관", n: cnt("archived") },
      ]} />
      <div className="pf-table">
        <div className="pf-tr hd cls"><span>클래스</span><span>교사</span><span>키트</span><span>수업 14일 · 전체</span><span>진도</span><span>마지막 활동</span><span>활성지수</span></div>
        {shown.length === 0 && <div className="ed-empty pf-none">없습니다</div>}
        {shown.map(({ c, s, t, u }) => {
          const prev = v.prevScore.c[c.id];
          return (
            <button key={c.id} type="button" className="pf-tr cls row" onClick={() => onOpen(c.teacherId)}>
              <span className="who"><b>{c.name || "(이름 없음)"}</b><small>{c.school}{c.capacity ? ` · 정원 ${c.capacity}` : ""}</small></span>
              <span>{u?.name ?? "—"}</span>
              <span className="nm">{kitName.get(c.kitId) ?? "—"}</span>
              <span className="num">{c.s14} · {c.sAll}</span>
              <span className="num">{c.chSel ? `${c.chDone}/${c.chSel}` : "—"}</span>
              <span className="dt">{ago(c.lastActivityAt ?? c.lastSessionAt, now)}</span>
              <span className="scr"><TierChip t={t} score={t === "archived" ? undefined : s} />{prev !== undefined && prev !== s && t !== "archived" && <em className={`pf-d ${s > prev ? "good" : "bad"}`}>{s > prev ? "▲" : "▼"}{Math.abs(s - prev)}</em>}</span>
            </button>
          );
        })}
      </div>
      <p className="pf-note">
        클래스 활성지수 = 최근성 40 + 최근 14일 수업 40 + 진도 20(고른 챕터 중 끝낸 비율).
        {loose > 0 && ` 최근 14일 수업 중 ${n(loose)}회는 클래스 없이 열려 여기 안 잡힙니다 — 「회원」 탭의 활성지수는 이것까지 셉니다.`}
      </p>
    </>
  );
}

// ── 고객 한 명 (서랍) ─────────────────────────────────────────────
function Person({ v, id, now, onClose, onChanged }: { v: View; id: number; now: number; onClose: () => void; onChanged: () => void }) {
  const { kitName, passByUser } = useDerived(v, now);
  const u = v.users.find((x) => x.id === id);
  if (!u) return null;
  const sc = userScore(u, now);
  const ps = (passByUser.get(u.id) ?? []).map((p) => ({ p, s: passState(p, now) }));
  const cls = v.classes.filter((c) => c.teacherId === u.id).map((c) => ({ c, s: classScore(c, now) }));
  const cs = v.consults[u.id] ?? [];
  const reason = internalReason(u, v.internal);
  const internal = reason !== null;
  const locked = reason === "플랫폼 관리자";
  const mark = async () => {
    try { await api("/api/ed/platform/internal", { method: "PUT", body: { id: u.id, internal: !internal } }); onChanged(); }
    catch (e) { window.alert(e instanceof Error ? e.message : "바꾸지 못했습니다"); }
  };
  return (
    <Drawer onClose={onClose} label={`${u.name} 회원 정보`} width={480}>
      <div className="pf-dr">
        <div className="pf-dr-h">
          <div><h2>{u.name || "(이름 없음)"}</h2><small>{typeLabel(u.accountType)}{levelLabel(u.schoolLevel) && ` · ${levelLabel(u.schoolLevel)}`}{u.school && ` · ${u.school}`}</small></div>
          <TierChip t={userTier(sc)} score={sc} />
          <button type="button" className="ed-x" aria-label="닫기" onClick={onClose}>×</button>
        </div>
        <dl className="pf-dl">
          <dt>이메일</dt><dd>{u.email || "—"}</dd>
          <dt>가입</dt><dd>{ymd(u.createdAt)} ({ago(u.createdAt, now)})</dd>
          <dt>마지막 접속</dt><dd>{u.lastLoginAt ? `${ymd(u.lastLoginAt)} (${ago(u.lastLoginAt, now)})` : "없음"} · 30일 {u.logins30}번</dd>
          <dt>로그인</dt><dd>{u.loginMethods.map((m) => LOGIN_METHODS[m] ?? m).join(" · ") || "—"}</dd>
          <dt>수업</dt><dd>7일 {u.s7} · 14일 {u.s14} · 30일 {u.s30} · 전체 {u.sAll}회{u.lastSessionAt && ` (마지막 ${ago(u.lastSessionAt, now)})`}</dd>
          <dt>마케팅 동의</dt><dd>{u.marketing ? "동의" : "안 함"}</dd>
          {u.suspendedAt && <><dt>정지</dt><dd>{ymd(u.suspendedAt)}</dd></>}
          {internal && <><dt>구분</dt><dd>내부 계정 ({reason}) — 회원 숫자에서 뺍니다</dd></>}
        </dl>
        {v.me.admin && !locked && (
          <button type="button" className="ed-btn sm pf-mark" onClick={() => void mark()}>{internal ? "회원으로 되돌리기" : "내부 계정으로 표시 (우리 팀 · 테스트)"}</button>
        )}
        <h3>이용권 <small>{ps.length}</small></h3>
        {ps.length === 0 ? <div className="ed-empty">없습니다</div> : ps.map(({ p, s }) => (
          <div key={p.id} className="pf-dr-row">
            <span><b>{kitLabel(kitName, p.kitId)}</b><small>{p.plan || "—"} · {sourceLabel(p.source)} · 받은 날 {md(p.grantedAt)}</small></span>
            <span className="r"><StateChip s={s} /><small>{s === "before" ? `기한 ${dday(p.activateBy, now)}` : p.expiresAt ? `~${ymd(p.expiresAt)}` : "기한 없음"}</small></span>
          </div>
        ))}
        <h3>클래스 <small>{cls.length}</small></h3>
        {cls.length === 0 ? <div className="ed-empty">없습니다 {u.sAll > 0 && "· 클래스 없이 수업을 엽니다"}</div> : cls.map(({ c, s }) => (
          <div key={c.id} className="pf-dr-row">
            <span><b>{c.name}</b><small>{kitName.get(c.kitId) ?? ""} · 수업 {c.sAll}회 · {ago(c.lastActivityAt ?? c.lastSessionAt, now)}</small></span>
            <span className="r"><TierChip t={classTier(c, s)} score={c.archivedAt ? undefined : s} /></span>
          </div>
        ))}
        {v.me.canConsult && <>
          <h3>고객상담 <small>{cs.length}</small></h3>
          {cs.length === 0 ? <div className="ed-empty">이어진 상담이 없습니다 (이메일 · 이름 · 학교가 같은 상담을 찾습니다)</div> : cs.map((c) => (
            <Link key={c.id} href={`/v3/consult?c=${c.id}`} className="pf-dr-row link">
              <span><b>{c.customer}</b><small>{ymd(c.receivedOn)}</small></span><span className="r">열기 ›</span>
            </Link>
          ))}
        </>}
      </div>
    </Drawer>
  );
}

// ── 수집 키 (관리자) ───────────────────────────────────────────────
function KeyModal({ v, onClose, onMade }: { v: View; onClose: () => void; onMade: () => void }) {
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const make = async () => {
    if (v.key && !window.confirm("새 키를 만들면 지금 수집기에 넣은 키는 바로 끊깁니다. 만들까요?")) return;
    setBusy(true);
    try { setKey((await api<{ key: string }>("/api/ed/platform/key", { method: "POST" })).key); onMade(); }
    catch (e) { setMsg(e instanceof Error ? e.message : "만들지 못했습니다"); }
    finally { setBusy(false); }
  };
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  return (
    <Modal onClose={onClose} label="수집 키">
      <div className="pf-key">
        <h2>수집 키</h2>
        <p>플랫폼(AWS) 쪽 수집기가 이 키로 데이터를 보냅니다. 키는 만들 때 <b>한 번만</b> 보입니다.</p>
        {v.key && !key && <p className="st">지금 키: <code>{v.key.prefix}…</code> · 만든 날 {ymd(v.key.createdAt)} · 마지막 수신 {v.key.lastUsedAt ? mdhm(v.key.lastUsedAt) : "아직 없음"}</p>}
        {key ? (
          <>
            <label className="ed-field"><span>새 키 — 수집기 설정(TB_KEY)에 넣으세요</span>
              <input className="ed-input" readOnly value={key} onFocus={(e) => e.currentTarget.select()} /></label>
            <label className="ed-field"><span>보낼 주소(TB_URL)</span>
              <input className="ed-input" readOnly value={`${origin}/api/ed/platform/ingest`} onFocus={(e) => e.currentTarget.select()} /></label>
            <button type="button" className="ed-btn sm" onClick={() => void navigator.clipboard?.writeText(key).then(() => setMsg("키를 복사했습니다"))}>키 복사</button>
          </>
        ) : (
          <button type="button" className="ed-btn pri" disabled={busy} onClick={() => void make()}>{v.key ? "새 키 만들기 (예전 키 끊김)" : "키 만들기"}</button>
        )}
        {msg && <p className="st">{msg}</p>}
      </div>
    </Modal>
  );
}

// ── 내부 계정 (관리자) ─────────────────────────────────────────────
// 「제외 계정」 — 직원 · 테스트 계정을 하나씩 넣고 뺀다(이메일 또는 회원 번호). 누르는 즉시 저장된다.
// 아래 「규칙」(도메인 · 학교 · 이름 · 앞글자)은 따로 「규칙 저장」.
function InternalModal({ v, onClose, onSaved }: { v: View; onClose: () => void; onSaved: () => void }) {
  const I = v.internal;
  const [f, setF] = useState({
    domains: I.domains.join(", "), schools: (I.schools ?? []).join(", "), names: (I.names ?? []).join(", "), prefixes: (I.prefixes ?? []).join(", "),
  });
  const [em, setEm] = useState<string[]>(I.emails ?? []);
  const [ids, setIds] = useState<number[]>(I.ids);
  const [q, setQ] = useState("");
  const [all, setAll] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; undo?: () => void } | null>(null);
  const split = (t: string) => t.split(/[,\n]+/).map((x) => x.trim()).filter(Boolean);
  const draft: PfInternal = { ...I, ids, emails: em, domains: split(f.domains).map((d) => d.toLowerCase().replace(/^@/, "")), schools: split(f.schools), names: split(f.names), prefixes: split(f.prefixes) };
  const hit = v.users.filter((u) => !u.deletedAt && isInternal(u, draft)).length;
  const kept = v.users.filter((u) => (I.keepIds ?? []).includes(u.id));
  const byEmail = useMemo(() => {
    const m = new Map<string, PfUser[]>();
    for (const u of v.users) { const k = u.email.trim().toLowerCase(); if (k) m.set(k, [...(m.get(k) ?? []), u]); }
    return m;
  }, [v.users]);
  const byId = useMemo(() => new Map(v.users.map((u) => [u.id, u])), [v.users]);
  const fail = (e: unknown) => setMsg({ text: e instanceof Error ? e.message : "저장하지 못했습니다" });
  const who = (u?: PfUser) => (u ? `${u.name || "(이름 없음)"} · ${u.school || typeLabel(u.accountType)}` : "");

  const putEmails = async (next: string[]) => {
    await api("/api/ed/platform/internal", { method: "PUT", body: { emails: next } });
    setEm(next);
  };
  const putId = async (id: number, on: boolean) => {
    await api("/api/ed/platform/internal", { method: "PUT", body: on ? { id, internal: true } : { id, internal: false, keep: false } });
    setIds((cur) => (on ? Array.from(new Set([...cur, id])) : cur.filter((x) => x !== id)));
  };
  const run = async (fn: () => Promise<void>, done?: { text: string; undo?: () => void }) => {
    setBusy(true);
    try { await fn(); onSaved(); setMsg(done ?? null); } catch (e) { fail(e); } finally { setBusy(false); }
  };

  // 추가 — 이메일 · 회원 번호를 여러 개 한 번에(붙여 넣기). 둘 다 아니면 찾은 사람 하나
  const sugg = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (t.length < 2 || /[\s,;@]/.test(t) || /^#?\d+$/.test(t)) return [];
    return v.users.filter((u) => !isInternal(u, { ...draft, domains: [], schools: [], names: [], prefixes: [] }) &&
      (u.name.toLowerCase().includes(t) || u.email.toLowerCase().includes(t) || String(u.id) === t.replace(/^#/, ""))).slice(0, 6);
  }, [q, v.users, em, ids]); // eslint-disable-line react-hooks/exhaustive-deps
  // 붙여 넣은 글 풀기 — 이메일 · 회원 번호는 한꺼번에, 그 밖은 「모양이 이상함」
  const parsed = useMemo(() => {
    const toks = Array.from(new Set(q.split(/[\s,;]+/).map((x) => x.trim().toLowerCase().replace(/^<|>$/g, "")).filter(Boolean)));
    const isEm = (x: string) => /^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/.test(x);
    const isId = (x: string) => /^#?\d+$/.test(x) && Number(x.replace(/^#/, "")) > 0;
    const newEm = toks.filter((x) => isEm(x) && !em.includes(x));
    const newIds = toks.filter(isId).map((x) => Number(x.replace(/^#/, ""))).filter((n) => !ids.includes(n));
    const dup = toks.filter((x) => (isEm(x) && em.includes(x)) || (isId(x) && ids.includes(Number(x.replace(/^#/, ""))))).length;
    const bad = toks.filter((x) => !isEm(x) && !isId(x));
    const bulk = toks.length > 1 || toks.some((x) => isEm(x) || isId(x));
    return { toks, newEm, newIds, dup, bad, bulk };
  }, [q, em, ids]);
  const addFromText = () => {
    const { toks, newEm, newIds, dup, bad, bulk } = parsed;
    if (!bulk && sugg.length === 1) return addUser(sugg[0]);
    if (!newEm.length && !newIds.length) {
      setMsg({ text: !toks.length ? "이메일이나 회원 번호를 적으세요." : dup ? "이미 목록에 있습니다." : "이메일 · 회원 번호 모양이 아닙니다. 이름은 적은 뒤 아래 목록에서 고르세요." });
      return;
    }
    const n = newEm.length + newIds.length;
    void run(async () => {
      if (newEm.length) await putEmails([...em, ...newEm]);
      for (const id of newIds) await putId(id, true);
      setQ("");
    }, { text: `${n}개를 제외 계정에 넣었습니다.${dup ? ` 이미 있던 ${dup}개는 그대로.` : ""}${bad.length ? ` 모양이 이상한 ${bad.length}개는 뺐습니다.` : ""}` });
  };
  const addUser = (u: PfUser) => {
    const e = u.email.trim().toLowerCase();
    void run(async () => { if (e) await putEmails(Array.from(new Set([...em, e]))); else await putId(u.id, true); setQ(""); },
      { text: `${u.name || e || `#${u.id}`} 을(를) 제외 계정에 넣었습니다.` });
  };
  const removeEmail = (e: string) => {
    const before = em;
    void run(() => putEmails(em.filter((x) => x !== e)), { text: `${e} 를 목록에서 뺐습니다.`, undo: () => void run(() => putEmails(before)) });
  };
  const removeId = (id: number) => {
    void run(() => putId(id, false), { text: `#${id} 를 목록에서 뺐습니다.`, undo: () => void run(() => putId(id, true)) });
  };

  const saveRules = async () => {
    try {
      await api("/api/ed/platform/internal", { method: "PUT", body: { domains: draft.domains, schools: draft.schools, names: draft.names, prefixes: draft.prefixes } });
      onSaved(); setMsg({ text: "규칙을 저장했습니다." });
    } catch (e) { fail(e); }
  };
  const toggleKeep = async (id: number) => {
    try { await api("/api/ed/platform/internal", { method: "PUT", body: { id, internal: true } }); setIds((c) => Array.from(new Set([...c, id]))); onSaved(); }
    catch (e) { fail(e); }
  };
  const field = (k: keyof typeof f, label: string, ph: string) => (
    <label className="ed-field"><span>{label}</span>
      <input className="ed-input" value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} placeholder={ph} /></label>
  );
  const matched = em.reduce((n, e) => n + (byEmail.get(e)?.length ?? 0), 0) + ids.filter((id) => byId.has(id)).length;
  return (
    <Modal onClose={onClose} label="내부 계정" width={620}>
      <div className="pf-key pf-int-m">
        <h2>내부 계정</h2>
        <p>우리 팀 · 테스트 계정은 회원 숫자 · 목록 · 날짜별 숫자에서 뺍니다(화면 위 「내부 계정 빼기」를 끄면 다시 보입니다).</p>

        <h3>제외 계정 <small>{em.length + ids.length}개 · 플랫폼 계정과 맞는 것 {matched}명</small></h3>
        <div className="pf-int-add">
          <textarea className="ed-input" value={q} onChange={(e) => setQ(e.target.value)} disabled={busy}
            rows={Math.min(8, Math.max(2, q.split("\n").length))}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); addFromText(); } }}
            placeholder={"이메일 · 회원 번호를 붙여 넣으세요 — 여러 개 한 번에 (한 줄에 하나 또는 쉼표로)\n이름을 적으면 맞는 회원을 찾아 줍니다"} aria-label="제외할 계정" />
          <div className="pf-int-addbar">
            <small>
              {parsed.bulk
                ? <>새로 넣을 것 <b>{parsed.newEm.length + parsed.newIds.length}개</b>{parsed.dup > 0 && ` · 이미 있음 ${parsed.dup}`}{parsed.bad.length > 0 && ` · 모양이 이상함 ${parsed.bad.length}`}</>
                : "Enter 넣기 · Shift+Enter 줄 바꿈"}
            </small>
            <button type="button" className="ed-btn pri" disabled={busy || !q.trim() || (parsed.bulk && parsed.newEm.length + parsed.newIds.length === 0)} onClick={addFromText}>
              {parsed.bulk && parsed.newEm.length + parsed.newIds.length > 1 ? `${parsed.newEm.length + parsed.newIds.length}개 넣기` : "넣기"}
            </button>
          </div>
        </div>
        {parsed.bulk && parsed.toks.length > 1 && (
          <div className="pf-int-prev" aria-label="넣을 것 미리 보기">
            {parsed.newEm.map((e) => {
              const us = byEmail.get(e) ?? [];
              return <span key={e} className={us.length ? "on" : ""} title={us.length ? us.map((u) => who(u)).join(", ") : "플랫폼에 아직 없는 주소"}>{e}{us.length ? ` · ${us[0].name || "이름 없음"}` : ""}</span>;
            })}
            {parsed.newIds.map((id) => <span key={id} className={byId.has(id) ? "on" : ""}>#{id}{byId.get(id)?.name ? ` · ${byId.get(id)!.name}` : ""}</span>)}
            {parsed.bad.map((x) => <span key={x} className="bad" title="이메일 · 회원 번호가 아니라 넣지 않습니다">{x}</span>)}
          </div>
        )}
        {sugg.length > 0 && (
          <div className="pf-int-sugg" role="listbox" aria-label="찾은 계정">
            {sugg.map((u) => (
              <button key={u.id} type="button" className="pf-dr-row" disabled={busy} onClick={() => addUser(u)}>
                <span><b>{u.name || "(이름 없음)"}</b><small>{u.email || "(이메일 없음)"} · #{u.id}</small></span><span className="r"><small>넣기 +</small></span>
              </button>
            ))}
          </div>
        )}
        {msg && (
          <p className="st" role="status">{msg.text}{msg.undo && <> <button type="button" className="ed-btn sm" disabled={busy} onClick={() => { const u = msg.undo!; setMsg(null); u(); }}>되돌리기</button></>}</p>
        )}
        <div className="pf-int-list">
          {em.length + ids.length === 0 && <p className="st">아직 없습니다. 직원 · 테스트 계정 이메일을 넣으세요.</p>}
          {/* 최근 넣은 것이 위로 · 처음엔 6개만, 나머지는 「모두 보기」 */}
          {[...em.map((e) => ({ k: `e${e}`, e })), ...ids.map((id) => ({ k: `i${id}`, id }))].reverse().slice(0, all ? undefined : 6).map((r) => {
            if ("e" in r && r.e) {
              const us = byEmail.get(r.e) ?? [];
              const e = r.e;
              return (
                <div key={r.k} className="pf-dr-row">
                  <span><b title={e}>{e}</b><small title={us.map((u) => who(u)).join(", ")}>{us.length ? us.map((u) => who(u)).join(", ") : "아직 가입 안 함 — 가입하면 바로 빠짐"}</small></span>
                  <button type="button" className="ed-btn sm" disabled={busy} onClick={() => removeEmail(e)} aria-label={`${e} 삭제`}>삭제</button>
                </div>
              );
            }
            const id = (r as { id: number }).id, u = byId.get(id);
            return (
              <div key={r.k} className="pf-dr-row">
                <span><b>#{id}{u?.email ? ` · ${u.email}` : ""}</b><small>{u ? who(u) : "플랫폼에 없는 번호"} · 회원 번호로 표시</small></span>
                <button type="button" className="ed-btn sm" disabled={busy} onClick={() => removeId(id)} aria-label={`#${id} 삭제`}>삭제</button>
              </div>
            );
          })}
          {em.length + ids.length > 6 && (
            <button type="button" className="ed-btn sm pf-int-more" onClick={() => setAll(!all)}>
              {all ? "접기" : `모두 보기 (${em.length + ids.length}개)`}
            </button>
          )}
        </div>

        <h3>규칙 <small>이 규칙과 제외 계정을 합쳐 내부 계정 {hit}명 (저장 전 미리 보기)</small></h3>
        {field("domains", "이메일 도메인 (쉼표로 여러 개)", "robodyne.co.kr")}
        {field("schools", "테스트 학교 · 기관 (이름에 이 글자가 들어가면)", "로보다인초등학교")}
        {field("names", "직원 이름 (한글 · 영문 — 영문은 순서 · 철자가 조금 달라도 같은 사람)", "홍길동, Hong Gildong")}
        {field("prefixes", "테스트 계정 앞글자 (이메일 앞부분 · 이름이 이렇게 시작하면)", "teacher")}
        <button type="button" className="ed-btn" onClick={() => void saveRules()}>규칙 저장</button>
        {!v.activityOk && <p className="st">가입 · 이용권 숫자는 바로 빠집니다. 하루 접속자 · 수업 숫자는 수집기를 새 판(사람별 활동 포함)으로 바꾼 뒤부터 빠집니다.</p>}
        {kept.length > 0 && <p className="st">규칙에 걸리지만 회원으로 둔 계정 {kept.length}명</p>}
        {kept.map((u) => (
          <div key={u.id} className="pf-dr-row"><span><b>{u.name || "(이름 없음)"}</b><small>{u.school || typeLabel(u.accountType)}</small></span>
            <button type="button" className="ed-btn sm" onClick={() => void toggleKeep(u.id)}>다시 내부로</button></div>
        ))}
        <button type="button" className="ed-btn pri" onClick={onClose}>닫기</button>
      </div>
    </Modal>
  );
}

// ── 웹 방문 (Vercel Web Analytics) ────────────────────────────────
interface WebRow { k: string; visitors: number; pageviews: number }
interface WebProject {
  id: string; name: string; enabled: boolean; error?: string;
  v7?: { visitors: number; pageviews: number }; p7?: { visitors: number; pageviews: number }; v30?: { visitors: number; pageviews: number };
  daily?: { d: string; visitors: number; pageviews: number }[];
  pages?: WebRow[]; refs?: WebRow[]; devices?: WebRow[]; countries?: WebRow[];
}
type WebView = { configured: false } | { configured: true; stale: boolean; error?: string; fetchedAt: string; projects: WebProject[] };
const DEVICE: Record<string, string> = { desktop: "컴퓨터", mobile: "휴대폰", tablet: "태블릿", "": "알 수 없음" };
const COUNTRY: Record<string, string> = { KR: "한국", US: "미국", JP: "일본", CN: "중국", VN: "베트남", "": "알 수 없음" };

function Web({ admin }: { admin: boolean }) {
  const [w, setW] = useState<WebView | null>(null);
  const [err, setErr] = useState("");
  const [sel, setSel] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(async (refresh = false) => {
    setBusy(true);
    try { setW(await api<WebView>(`/api/ed/platform/web${refresh ? "?refresh=1" : ""}`)); setErr(""); }
    catch (e) { setErr(e instanceof Error ? e.message : "불러오지 못했습니다"); }
    finally { setBusy(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  if (err) return <div className="ed-err">{err}</div>;
  if (!w) return <div className="ed-empty">Vercel 에서 가져오는 중</div>;
  if (!w.configured) {
    return (
      <div className="pf-empty">
        <b>웹 방문 데이터가 아직 연결되지 않았습니다.</b>
        <p>Vercel 토큰을 업무관리(teamboard-aiot) 프로젝트 환경변수 <code>VERCEL_ANALYTICS_TOKEN</code> 에 넣고 다시 배포하면 나타납니다.</p>
      </div>
    );
  }
  const on = w.projects.filter((p) => p.enabled);
  const off = w.projects.filter((p) => !p.enabled);
  const cur = on.find((p) => p.id === sel) ?? on[0];
  const label = (n: string) => n.replace(/^eduino-aiot-frontend$/, "플랫폼 화면 (eduino-aiot-frontend)");
  return (
    <>
      <div className="pf-tools">
        <span className="pf-when">Vercel Web Analytics · {mdhm(w.fetchedAt)} 가져옴{w.stale ? " (지난 값)" : ""} · 매일 새벽 4시 갱신</span>
        <span className="pf-sp" />
        {admin && <button type="button" className="ed-btn sm" disabled={busy} onClick={() => void load(true)}>{busy ? "가져오는 중" : "새로 가져오기"}</button>}
      </div>
      {w.error && <div className="pf-stale" role="status">Vercel 에서 새로 못 가져왔습니다: {w.error}</div>}
      <div className="pf-table pf-webt">
        <div className="pf-tr hd web"><span>프로젝트</span><span>7일 방문자</span><span>7일 페이지뷰</span><span>30일 방문자</span><span>30일 페이지뷰</span></div>
        {on.map((p) => (
          <button key={p.id} type="button" className={`pf-tr web row${cur?.id === p.id ? " on" : ""}`} onClick={() => setSel(p.id)}>
            <span className="who"><b>{label(p.name)}</b></span>
            <span className="num">{n(p.v7?.visitors ?? 0)} <Delta now={p.v7?.visitors ?? 0} prev={p.p7?.visitors} /></span>
            <span className="num">{n(p.v7?.pageviews ?? 0)}</span>
            <span className="num">{n(p.v30?.visitors ?? 0)}</span>
            <span className="num">{n(p.v30?.pageviews ?? 0)}</span>
          </button>
        ))}
        {on.length === 0 && <div className="ed-empty pf-none">분석이 켜진 프로젝트가 없습니다</div>}
      </div>
      {off.length > 0 && (
        <p className="pf-note">분석이 꺼져 있는 프로젝트 {off.length}개: {off.map((p) => p.name).join(" · ")} — Vercel 에서 그 프로젝트의 Analytics 를 켜고 코드에 Web Analytics 를 넣으면 다음 날부터 쌓입니다.{off.some((p) => p.error) && " (일부는 가져오는 중 오류)"}</p>
      )}
      {cur && (
        <div className="pf-grid">
          <section className="pf-card wide">
            <h2>{label(cur.name)} · 하루 방문자 <small>최근 30일 · 지난주 대비 <Delta now={cur.v7?.visitors ?? 0} prev={cur.p7?.visitors} /></small></h2>
            <Bars data={(cur.daily ?? []).map((d) => ({ k: d.d, label: `${d.d.slice(5, 7)}.${d.d.slice(8, 10)}`, v: d.visitors, tip: `${d.d.slice(5, 7)}.${d.d.slice(8, 10)} · 방문자 ${d.visitors} · 페이지뷰 ${d.pageviews}` }))} unit="명" />
          </section>
          <section className="pf-card">
            <h2>많이 본 페이지 <small>30일 · 페이지뷰</small></h2>
            <HBars rows={(cur.pages ?? []).filter((r) => r.k !== "Others").map((r) => ({ label: r.k || "/", v: r.pageviews }))} />
          </section>
          <section className="pf-card">
            <h2>들어온 곳 <small>30일 · 방문자</small></h2>
            <HBars rows={(cur.refs ?? []).filter((r) => r.k !== "Others").map((r) => ({ label: r.k || "직접 입력 · 북마크", v: r.visitors }))} />
          </section>
          <section className="pf-card">
            <h2>기기 <small>30일 · 방문자</small></h2>
            <HBars rows={(cur.devices ?? []).map((r) => ({ label: DEVICE[r.k] ?? r.k, v: r.visitors }))} />
          </section>
          <section className="pf-card">
            <h2>나라 <small>30일 · 방문자</small></h2>
            <HBars rows={(cur.countries ?? []).filter((r) => r.k !== "Others").map((r) => ({ label: COUNTRY[r.k] ?? r.k, v: r.visitors }))} />
          </section>
        </div>
      )}
      <p className="pf-note">방문자는 Vercel 이 하루 단위로 센 익명 방문자입니다(로그인 회원과 1:1 로 이어지지 않음). 날짜는 UTC 기준입니다.</p>
    </>
  );
}

