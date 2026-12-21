"use client";

// 전체 데이터 (인사이트 › 전체 데이터, /v3/platform, 0054) — 에듀이노 플랫폼(AWS)에서 받은 원본을 표로 찾아보는 화면.
//   2026-12-17 개편: 표 일곱 — 회원 · 이용권 · 클래스 · 날짜별 · 방문 · 비용 · 용어. 숫자 요약은 「핵심 지표」가 맡는다.
//   주소로 거른 채 열린다 — ?tab=people&f=active7 · ?tab=passes&f=soon · ?tab=people&u=<회원 번호>(서랍) …
//   「핵심 지표」의 명단이 여기로 이어진다(같은 조건 = 같은 숫자). 키트별 이용은 「클래스」 탭 아래.
//   데이터: 플랫폼 쪽 수집기가 하루 한 번 보낸 묶음. 여기서는 읽기만 한다(원본은 플랫폼 RDS)
//   보기: 모두. 이메일은 관리자만 전체로 보인다
//   관리자 도구(데이터 올리기 · 내부 계정 · 수집 키)는 설정 › 고객 데이터로 옮겼다(2026-12-17 · account/CustomerData.tsx)
import { shortKit } from "@/lib/insight/map";
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  LOGIN_METHODS, PASS_STATE_LABEL, TIER_LABEL, classScore, classTier, inLast7, internalReason, isInternal, isPaid, levelLabel, passLive, passState, pfLabel,
  sourceLabel, typeLabel, userScore, userTier,
  type ClassTier, type PassState, type PfClass, type PfDay, type PfInternal, type PfKit, type PfPass, type PfUser,
} from "@/lib/insight/words";
import { api, Drawer, Modal, Seg } from "@/components/common/ui";
import { pfGet } from "./pf-cache";
import { FlowSpineLive } from "./flow-spine";
import type { FlowKey } from "@/lib/insight/flow";
import { Glossary, GlossaryList } from "./platform-help";
import { compute, type CostData, type Settings } from "@/lib/insight/calc";
import type { SupportStats } from "@/lib/insight/contact";
import { ACCESS_LABEL, type AccessRow, type AccessWhat } from "@/lib/core/access-log-shared";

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
type Tab = "people" | "passes" | "classes" | "days" | "web" | "cost" | "terms";
const TABS: Tab[] = ["people", "passes", "classes", "days", "web", "cost", "terms"];
// 표마다 흐름 줄기에서 진하게 보일 단계 · 단계를 누르면 그 표로
const SPINE: Record<Tab, FlowKey[]> = { people: ["signup"], passes: ["pass"], classes: ["class"], days: [], web: ["web"], cost: ["paid"], terms: [] };
const TAB_OF: Partial<Record<FlowKey, Tab>> = { web: "web", signup: "people", pass: "passes", class: "classes", paid: "cost" };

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
  const [err, setErr] = useState("");
  const [tab, setTabRaw] = useState<Tab>("people");
  // 처음 거르기(?f=) — 「핵심 지표」 명단에서 「모두 보기」로 오면 같은 조건으로 연다
  const [init, setInit] = useState("");
  const [open, setOpen] = useState<number | null>(null);
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const t = q.get("tab") as Tab | null;
    if (t && TABS.includes(t)) setTabRaw(t);
    setInit(q.get("f") ?? "");
    const u = Number(q.get("u"));
    if (Number.isInteger(u) && u > 0) setOpen(u);
  }, []);
  const setTab = (t: Tab) => {
    setTabRaw(t); setInit("");
    try { const u = new URL(window.location.href); u.searchParams.set("tab", t); u.searchParams.delete("f"); u.searchParams.delete("u"); window.history.replaceState(null, "", u); } catch { /* 주소 없음 */ }
  };

  const load = useCallback(async (fresh = true) => {
    try { setRaw(await pfGet<Omit<View, "cfg">>("/api/ed/platform", { fresh })); setErr(""); }
    catch (e) { setErr(e instanceof Error ? e.message : "불러오지 못했습니다"); }
  }, []);
  useEffect(() => { void load(false); }, [load]);

  if (err) return <div className="ed-page pf lin"><h1 className="ed-h1">전체 데이터</h1><div className="ed-err">{err}</div></div>;
  if (!v) return <div className="ed-page pf lin"><h1 className="ed-h1">전체 데이터</h1><div className="ed-empty">불러오는 중</div></div>;

  const internalN = v.users.filter((u) => !u.deletedAt && isInternal(u, v.internal)).length;
  const toggleHide = () => { const h = !hide; setHide(h); try { localStorage.setItem(HIDE_KEY, h ? "1" : "0"); } catch { /* 저장소 없음 */ } };

  if (!v.latest) {
    return (
      <div className="ed-page pf lin">
        <div className="pf-head"><h1 className="ed-h1">전체 데이터</h1></div>
        <div className="pf-empty">
          <b>아직 받은 플랫폼 데이터가 없습니다.</b>
          <p>플랫폼(AWS) 쪽 수집기가 하루 한 번 회원 · 이용권 · 수업 숫자를 보내면 여기에 나타납니다.</p>
          {v.me.admin ? <p>관리자는 <Link href="/v3/settings#data">설정 › 고객 데이터</Link>에서 수집 키를 만들거나 수집 파일을 올립니다.</p>
                      : <p>관리자가 수집기를 연결하면 바로 보입니다.</p>}
        </div>
        <h2 className="pf-sec">웹 방문</h2>
        <Web admin={v.me.admin} />
      </div>
    );
  }

  const now = Date.parse(v.latest.takenAt);
  const staleDays = Math.floor((Date.now() - now) / DAY);
  return (
    <div className="ed-page pf lin">
      <div className="pf-head">
        <h1 className="ed-h1">전체 데이터</h1>
        <span className="pf-when" title={`받은 때 ${mdhm(v.latest.receivedAt)}${v.latest.receivedBy ? ` · ${v.latest.receivedBy}` : ""}`}>
          {mdhm(v.latest.takenAt)} 기준 · {v.latest.source === "collector" ? "수집기" : "올린 파일"}
        </span>
        {staleDays >= 2 && <span className="pf-old" role="status" title="플랫폼 쪽 수집기가 돌고 있는지 확인하세요">{staleDays}일 지남</span>}
        <span className="pf-sp" />
        {internalN > 0 && (
          <label className="pf-hide" title="우리 팀 · 테스트 계정(관리자가 정함)을 숫자와 목록에서 뺍니다">
            <input type="checkbox" checked={hide} onChange={toggleHide} /> 내부 계정 {internalN}명 빼기
          </label>
        )}
        <Glossary />
      </div>
      <FlowSpineLive active={SPINE[tab]} label="표가 다루는 흐름" onNode={(k) => { const t = TAB_OF[k]; if (t) setTab(t); return !!t; }} />
      <Seg<Tab> value={tab} onChange={setTab} options={[
        { v: "people", label: "회원", n: v.users.filter((u) => !u.deletedAt && !isInternal(u, v.cfg)).length },
        { v: "passes", label: "이용권" }, { v: "classes", label: "클래스" }, { v: "days", label: "날짜별" },
        { v: "web", label: "방문" }, { v: "cost", label: "비용" }, { v: "terms", label: "용어" },
      ]} />
      {v.baseFrom && v.cfg === v.internal && (
        <p className="pf-base" role="note">내부 계정 기준을 {mdhm(v.baseFrom)}에 바꿨습니다 — 지난 수집과의 비교는 다음 수집부터.</p>
      )}
      {tab === "people" && <People key={`p${init}`} v={v} now={now} init={init} onOpen={setOpen} />}
      {tab === "passes" && <Passes key={`s${init}`} v={v} now={now} init={init} onOpen={setOpen} />}
      {tab === "classes" && <Classes v={v} now={now} onOpen={setOpen} />}
      {tab === "days" && <Days v={v} />}
      {tab === "web" && <Web admin={v.me.admin} />}
      {tab === "cost" && <Cost v={v} now={now} />}
      {tab === "terms" && <div className="pf-terms pf-key"><GlossaryList />{v.me.admin && <AccessLog />}</div>}

      {open !== null && <Person v={v} id={open} now={now} onClose={() => setOpen(null)} onChanged={() => void load()} />}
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

function Delta({ now, prev, good = "up" }: { now: number; prev: number | undefined; good?: "up" | "down" }) {
  if (prev === undefined || prev === now) return null;
  const d = now - prev, up = d > 0;
  return <em className={`pf-d ${(up ? good === "up" : good === "down") ? "good" : "bad"}`}>{up ? "▲" : "▼"} {Math.abs(d)}</em>;
}

const TierChip = ({ t, score }: { t: ClassTier; score?: number }) => (
  <span className={`pf-tier ${t}`}>{TIER_LABEL[t]}{score !== undefined && <b>{score}</b>}</span>
);
const StateChip = ({ s }: { s: PassState }) => <span className={`pf-st ${s}`}>{PASS_STATE_LABEL[s]}</span>;

/** 키트별 이용 — 「클래스」 탭 아래 */
function KitUse({ v, now }: { v: View; now: number }) {
  const passHolders = new Map<number, Set<number>>();
  for (const p of v.passes) if (passLive(passState(p, now))) passHolders.set(p.kitId, (passHolders.get(p.kitId) ?? new Set()).add(p.userId));
  const kits = v.kits.filter((k) => k.sAll > 0 || passHolders.has(k.id)).sort((a, b) => b.s30 - a.s30 || (passHolders.get(b.id)?.size ?? 0) - (passHolders.get(a.id)?.size ?? 0));
  const q = v.latest!.extra.quality;
  if (!kits.length) return null;
  return (
    <section className="pf-kits" aria-label="키트별 이용">
      <h2 className="pf-sec">키트별 이용</h2>
      <div className="pf-table">
        <div className="pf-tr hd kit"><span>키트</span><span>이용 중 회원</span><span>7일 수업</span><span>30일 수업</span><span>30일 교사</span></div>
        {kits.map((k) => (
          <div key={k.id} className="pf-tr kit">
            <span className="nm" title={k.name}>{shortKit(k.name)}</span><span>{n(passHolders.get(k.id)?.size ?? 0)}</span>
            <span>{n(k.s7)}</span><span>{n(k.s30)}</span><span>{n(k.teachers30)}</span>
          </div>
        ))}
      </div>
      {q && (
        <p className="pf-note" title={`종료를 안 누른 수업이 많아(3시간 넘는 수업 ${n(q.longSessions)}회) 하루 수업 시간은 한 수업 3시간까지만 셉니다`}>
          수업 시간 중간값 {q.medianMinutes ?? "—"}분
          {v.latest!.extra.inquiries && ` · 플랫폼 문의 ${v.latest!.extra.inquiries.total}건(답변 대기 ${v.latest!.extra.inquiries.open}건)`}
        </p>
      )}
    </section>
  );
}

// ── 고객 ─────────────────────────────────────────────────────────
type PFilter = "all" | "active7" | "active30" | "s7" | "s14" | "new" | "drop";
type PTier = "" | "hot" | "warm" | "cold";
type PSort = "score" | "new" | "login" | "s14";
const P_FILTERS: PFilter[] = ["all", "active7", "active30", "s7", "s14", "new", "drop"];
function People({ v, now, init, onOpen }: { v: View; now: number; init: string; onOpen: (id: number) => void }) {
  const { people, passByUser, score } = useDerived(v, now);
  const [f, setF] = useState<PFilter>(P_FILTERS.includes(init as PFilter) ? init as PFilter : "all");
  const [tier, setTier] = useState<PTier>(init === "hot" || init === "warm" || init === "cold" ? init : "");
  const [sort, setSort] = useState<PSort>(init === "s14" || init === "s7" ? "s14" : init === "active7" || init === "active30" ? "login" : "score");
  const [type, setType] = useState("");
  const seen = (u: PfUser, d: number) => !!u.lastLoginAt && now - Date.parse(u.lastLoginAt) <= d * DAY;
  const hit = (u: PfUser, t: PFilter) => t === "all" || (t === "active7" ? seen(u, 7) : t === "active30" ? seen(u, 30) : t === "s7" ? u.s7 > 0 : t === "s14" ? u.s14 > 0
    : t === "new" ? inLast7(u.createdAt, now) : drop(u));
  const [q, setQ] = useState("");
  const drop = (u: PfUser) => v.prevScore.u[u.id] !== undefined && v.prevScore.u[u.id] - (score.get(u.id) ?? 0) >= 20;
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return people.filter((u) => {
      const sc = score.get(u.id) ?? 0;
      if (tier && userTier(sc) !== tier) return false;
      if (!hit(u, f)) return false;
      if (type && u.accountType !== type) return false;
      return !s || [u.name, u.school, u.email, `#${u.id}`].some((x) => x.toLowerCase().includes(s));
    }).sort((a, b) => sort === "new" ? Date.parse(b.createdAt) - Date.parse(a.createdAt)
      : sort === "login" ? (Date.parse(b.lastLoginAt ?? "") || 0) - (Date.parse(a.lastLoginAt ?? "") || 0)
      : sort === "s14" ? b.s14 - a.s14 || b.sAll - a.sAll
      : (score.get(b.id) ?? 0) - (score.get(a.id) ?? 0) || b.id - a.id);
  }, [people, score, f, tier, sort, type, q, now]); // eslint-disable-line react-hooks/exhaustive-deps
  const count = (t: PFilter) => people.filter((u) => hit(u, t)).length;
  const types = Array.from(new Set(people.map((u) => u.accountType))).filter(Boolean);
  return (
    <>
      <div className="pf-tools">
        <Seg<PFilter> value={f} onChange={setF} options={[
          { v: "all", label: "전체" }, { v: "active7", label: "7일 접속", n: count("active7") }, { v: "active30", label: "30일 접속", n: count("active30") },
          { v: "s7", label: "7일 수업", n: count("s7") }, { v: "s14", label: "14일 수업", n: count("s14") }, { v: "new", label: "7일 가입", n: count("new") }, { v: "drop", label: "떨어짐", n: count("drop") },
        ]} />
        <select className="ed-input pf-sel" value={tier} onChange={(e) => setTier(e.target.value as PTier)} aria-label="활성 단계">
          <option value="">모든 단계</option><option value="hot">활발</option><option value="warm">보통</option><option value="cold">잠듦</option>
        </select>
        <select className="ed-input pf-sel" value={type} onChange={(e) => setType(e.target.value)} aria-label="가입 유형">
          <option value="">모든 유형</option>
          {types.map((t) => <option key={t} value={t}>{typeLabel(t)}</option>)}
        </select>
        <select className="ed-input pf-sel" value={sort} onChange={(e) => setSort(e.target.value as PSort)} aria-label="정렬">
          <option value="score">활성지수 높은 순</option><option value="new">최근 가입 순</option><option value="login">최근 접속 순</option><option value="s14">14일 수업 많은 순</option>
        </select>
        <input className="ed-input pf-q" value={q} onChange={(e) => setQ(e.target.value)} placeholder="#번호 · 학교 찾기" aria-label="회원 찾기" />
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
              <span className="who"><b>{pfLabel(u)}</b><small>{typeLabel(u.accountType)}{levelLabel(u.schoolLevel) && ` · ${levelLabel(u.schoolLevel)}`}{cs && <em className="pf-cs">상담 {cs.length}</em>}{isInternal(u, v.internal) && <em className="pf-int">내부</em>}</small></span>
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
type SFilter = "all" | "live" | "soon" | "before" | "over";
const S_FILTERS: SFilter[] = ["all", "live", "soon", "before", "over"];
const sHit = (s: PassState, f: SFilter) => f === "all" || (f === "live" ? passLive(s) : f === "over" ? s === "expired" || s === "missed" || s === "ended" : s === f);
function Passes({ v, now, init, onOpen }: { v: View; now: number; init: string; onOpen: (id: number) => void }) {
  const { kitName, userById } = useDerived(v, now);
  const [f, setF] = useState<SFilter>(S_FILTERS.includes(init as SFilter) ? init as SFilter : "all");
  const [kit, setKit] = useState(0);
  const [q, setQ] = useState("");
  const all = useMemo(() => v.passes.map((p) => ({ p, s: passState(p, now), u: userById.get(p.userId) })).filter((x) => x.u && !x.u.deletedAt && !isInternal(x.u, v.cfg)), [v.passes, v.cfg, now, userById]);
  // 상태마다 볼 날짜가 다르다 — 곧 만료는 만료일, 시작 전은 시작 기한, 나머지는 받은 날(최근 먼저)
  const key = (x: (typeof all)[number]) => x.s === "soon" ? Date.parse(x.p.expiresAt!) : x.s === "before" ? Date.parse(x.p.activateBy!) : -(Date.parse(x.p.grantedAt ?? "") || 0);
  const shown = useMemo(() => {
    const w = q.trim().toLowerCase();
    return all.filter((x) => sHit(x.s, f) && (!kit || x.p.kitId === kit) && (!w || [x.u!.name, x.u!.school, x.u!.email, x.p.plan, `#${x.u!.id}`].some((t) => t.toLowerCase().includes(w))))
      .sort((a, b) => key(a) - key(b));
  }, [all, f, kit, q]); // eslint-disable-line react-hooks/exhaustive-deps
  const cnt = (t: SFilter) => all.filter((x) => sHit(x.s, t)).length;
  const kits = Array.from(new Set(all.map((x) => x.p.kitId))).filter(Boolean);
  const plans = useMemo(() => {
    const m = new Map<string, { plan: string; source: string; total: number; live: number }>();
    for (const x of all) {
      const k = `${x.p.plan}|${x.p.source}`;
      const r = m.get(k) ?? { plan: x.p.plan || "(플랜 없음)", source: sourceLabel(x.p.source), total: 0, live: 0 };
      r.total++; if (passLive(x.s)) r.live++; m.set(k, r);
    }
    return Array.from(m.values()).sort((a, b) => b.total - a.total);
  }, [all]);
  const [limit, setLimit] = useState(200);
  return (
    <>
      <div className="pf-tools">
        <Seg<SFilter> value={f} onChange={setF} options={[
          { v: "all", label: "전체", n: all.length }, { v: "live", label: "이용 중", n: cnt("live") }, { v: "soon", label: "2주 안 만료", n: cnt("soon") },
          { v: "before", label: "받고 시작 안 함", n: cnt("before") }, { v: "over", label: "끝남", n: cnt("over") },
        ]} />
        <select className="ed-input pf-sel" value={kit} onChange={(e) => setKit(Number(e.target.value))} aria-label="키트">
          <option value={0}>모든 키트</option>
          {kits.map((k) => <option key={k} value={k}>{shortKit(kitName.get(k) ?? `키트 ${k}`)}</option>)}
        </select>
        <input className="ed-input pf-q" value={q} onChange={(e) => setQ(e.target.value)} placeholder="#번호 · 학교 · 플랜 찾기" aria-label="이용권 찾기" />
      </div>
      <div className="pf-table" data-user-text>
        <div className="pf-tr hd pas2"><span>회원</span><span>키트</span><span>플랜 · 받은 경로</span><span>받은 날</span><span>기한</span><span>상태</span></div>
        {shown.length === 0 && <div className="ed-empty pf-none">맞는 이용권이 없습니다</div>}
        {shown.slice(0, limit).map((x) => (
          <button key={x.p.id} type="button" className="pf-tr pas2 row" onClick={() => onOpen(x.p.userId)}>
            <span className="who"><b>{pfLabel(x.u)}</b><small>{x.u!.school || typeLabel(x.u!.accountType)}</small></span>
            <span className="nm" title={kitLabel(kitName, x.p.kitId)}>{x.p.kitId ? shortKit(kitLabel(kitName, x.p.kitId)) : "키트 고르기 전"}</span>
            <span><small>{x.p.plan || "—"} · {sourceLabel(x.p.source)}</small></span>
            <span className="dt">{ymd(x.p.grantedAt)}</span>
            <span className={`dt${x.s === "soon" ? " warn" : ""}`}>{x.s === "before" || x.s === "missed" ? `시작 ${dday(x.p.activateBy, now)}` : x.p.expiresAt ? `${ymd(x.p.expiresAt)}${x.s === "soon" ? ` · ${dday(x.p.expiresAt, now)}` : ""}` : "기한 없음"}</span>
            <span><StateChip s={x.s} /></span>
          </button>
        ))}
      </div>
      {shown.length > limit && <button type="button" className="ed-btn sm pf-more" onClick={() => setLimit((l) => l + 200)}>{n(shown.length - limit)}건 더 보기</button>}
      <h2 className="pf-sec">플랜 · 받은 경로</h2>
      <div className="pf-table" data-user-text>
        <div className="pf-tr hd plan"><span>플랜</span><span>받은 경로</span><span>전체</span><span>이용 중</span></div>
        {plans.map((p) => <div key={`${p.plan}${p.source}`} className="pf-tr plan"><span className="nm">{p.plan}</span><span>{p.source}</span><span>{n(p.total)}</span><span>{n(p.live)}</span></div>)}
      </div>
    </>
  );
}

// ── 날짜별 ───────────────────────────────────────────────────────
function Days({ v }: { v: View }) {
  const [limit, setLimit] = useState(60);
  const rows = [...v.daily].reverse();
  const own = v.cfg === v.internal && v.activityOk;
  return (
    <>
      <p className="pf-note">{own ? "내부 계정을 뺀 숫자" : "접속 · 수업은 내부 계정 포함"} · 수업 시간은 한 수업 3시간까지</p>
      <div className="pf-table">
        <div className="pf-tr hd day"><span>날짜</span><span>가입</span><span>접속</span><span>로그인</span><span>수업</span><span>수업한 교사</span><span>수업 시간</span><span>이용권 지급</span></div>
        {rows.length === 0 && <div className="ed-empty pf-none">날짜별 기록이 없습니다</div>}
        {rows.slice(0, limit).map((d) => (
          <div key={d.d} className="pf-tr day">
            <span className="dt">{d.d.replace(/-/g, ".")}</span><span>{n(d.signups)}</span><span>{n(d.active)}</span><span>{n(d.logins)}</span>
            <span>{n(d.sessions)}</span><span>{n(d.teachers)}</span><span>{n(d.minutes)}분</span><span>{n(d.passes)}</span>
          </div>
        ))}
      </div>
      {rows.length > limit && <button type="button" className="ed-btn sm pf-more" onClick={() => setLimit((l) => l + 120)}>{n(rows.length - limit)}일 더 보기</button>}
    </>
  );
}

// ── 비용 ─────────────────────────────────────────────────────────
type CostIns = { settings: Settings; cost: { configured: boolean } & CostData; support: SupportStats | null };
const MIX_LABEL = { teacher: "이용권 · 교사 · 개인 계정", org: "이용권 · 기관 계정", kit: "키트 구매" } as const;
function Cost({ v, now }: { v: View; now: number }) {
  const [ins, setIns] = useState<CostIns | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => { api<CostIns>("/api/ed/platform/insights").then(setIns).catch((e) => setErr(e instanceof Error ? e.message : "불러오지 못했습니다")); }, []);
  const C = useMemo(() => (ins ? compute({ now, users: v.users, passes: v.passes, classes: v.classes, kits: v.kits, daily: v.daily, internal: v.internal, prevUserScore: {}, cost: ins.cost.configured ? ins.cost : null, web: [], settings: ins.settings }) : null), [ins, v, now]);
  if (err) return <div className="ed-err">{err}</div>;
  if (!C) return <div className="ed-empty">불러오는 중</div>;
  const won = (x: number) => `${n(Math.round(x))}원`;
  return (
    <>
      <h2 className="pf-sec first" title="결제한 쪽(학교 예산 · 개인 카드)은 플랫폼 기록에 없어 계정 종류로 나눈 근사치입니다. 수수료는 설정 값.">매출 구성 · 마진 <small>최근 1년</small></h2>
      <div className="pf-table">
        <div className="pf-tr hd mix"><span>구분</span><span>판매</span><span>매출</span><span>수수료</span><span>남는 돈</span><span>마진</span></div>
        {C.mix.rows.map((r) => (
          <div key={r.key} className="pf-tr mix"><span className="nm">{MIX_LABEL[r.key]}</span><span>{n(r.n)}건 · {n(r.buyers)}명</span><span>{won(r.gross)}</span><span>{won(r.fee)}</span><span>{won(r.net)}</span>
            <span title={r.key === "kit" && !C.mix.kitCostSet ? "설정 › 키트 1개 원가를 넣으면 계산됩니다" : r.key === "kit" ? "남는 돈 − 키트 원가 × 판매 수" : "이용권은 서버 · 콘텐츠 원가를 아래 운영비로 따로 봅니다"}>
              {r.margin === null ? (r.key === "kit" ? "원가 미입력" : "—") : won(r.margin)}</span></div>
        ))}
        <div className="pf-tr mix sum"><span>합계</span><span /><span>{won(C.mix.gross)}</span><span /><span>{won(C.mix.net)}</span><span /></div>
      </div>
      <p className="pf-note" title="운영비 = 지금 한 달 운영비 × 12 · 사람 인건비 · 콘텐츠 제작비는 빠짐">
        1년 운영비 {won(C.mix.cost12)}{C.mix.net > 0 ? ` · 남는 돈의 ${Math.round((C.mix.cost12 / C.mix.net) * 100)}%` : ""}
        {C.mix.unpricedN > 0 && ` · 가격 미정 ${n(C.mix.unpricedN)}건 빠짐`}
        {C.mix.adminPaidOut > 0 && ` · 관리자 지급 유료 ${n(C.mix.adminPaidOut)}건은 설정상 매출 아님`}
      </p>
      {ins!.support && (
        <p className="pf-note" title="고객 응대 › 연락 기록 · 상담 기록에 적은 분의 합 (최근 30일)">
          응대 시간 30일 {n(ins!.support.minutes)}분 · 기록 {n(ins!.support.records)}건 중 {n(ins!.support.logged)}건에 분 적음
          {C.paidUsers > 0 && ins!.support.logged > 0 ? ` · 유료 회원 1명당 ${(ins!.support.minutes / C.paidUsers).toFixed(1)}분` : ""}
        </p>
      )}
      <h2 className="pf-sec">비용 항목 <small>한 달</small></h2>
      <p className="pf-note" title={`환율 ${n(ins!.settings.fx || 1400)}원`}>{C.cost.basis} · AWS · 기타는 설정에 넣은 금액</p>
      <div className="pf-table" data-user-text>
        <div className="pf-tr hd cost"><span>항목</span><span>묶음</span><span>구분</span><span>한 달</span></div>
        {C.cost.parts.length === 0 && <div className="ed-empty pf-none">비용 기록이 없습니다</div>}
        {C.cost.parts.map((r) => (
          <div key={r.label} className="pf-tr cost"><span className="nm">{r.label}</span><span>{r.group === "vercel" ? "Vercel" : r.group === "aws" ? "AWS" : "기타"}</span><span>{r.kind === "fixed" ? "고정" : "변동"}</span><span>{won(r.krw)}</span></div>
        ))}
        <div className="pf-tr cost sum"><span>합계</span><span /><span /><span>{won(C.cost.month)}</span></div>
      </div>
      <h2 className="pf-sec">월별</h2>
      <div className="pf-table">
        <div className="pf-tr hd cost"><span>달</span><span>AWS</span><span>Vercel</span><span>합계</span></div>
        {C.cost.monthsCost.length === 0 && <div className="ed-empty pf-none">월별 기록이 없습니다</div>}
        {[...C.cost.monthsCost].reverse().map((m) => (
          <div key={m.m} className="pf-tr cost"><span className="dt">{m.m.replace("-", ".")}{m.partial ? " (추정)" : ""}</span><span>{won(m.aws)}</span><span>{won(m.vercel)}</span><span>{won(m.aws + m.vercel)}</span></div>
        ))}
      </div>
      <p className="pf-note"><Link href="/v3/insights">비용 · 매출 자세히 →</Link></p>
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
      <KitUse v={v} now={now} />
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
    <Drawer onClose={onClose} label={`${pfLabel(u)} 정보`} width={480}>
      <div className="pf-dr">
        <div className="pf-dr-h">
          <div><h2>{pfLabel(u)}</h2><small>{typeLabel(u.accountType)}{levelLabel(u.schoolLevel) && ` · ${levelLabel(u.schoolLevel)}`}{u.school && ` · ${u.school}`}</small></div>
          <TierChip t={userTier(sc)} score={sc} />
          <button type="button" className="ed-x" aria-label="닫기" onClick={onClose}>×</button>
        </div>
        <dl className="pf-dl">
          {u.email ? <><dt>이메일</dt><dd>{u.email}</dd></> : <><dt>연락</dt><dd title="이름 · 이메일은 업무관리에 남기지 않습니다(국외 보관 줄이기). 플랫폼 관리 화면에서 회원 번호로 찾으세요.">플랫폼에서 #{u.id}</dd></>}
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
export function KeyModal({ v, onClose, onMade }: { v: Pick<View, "key">; onClose: () => void; onMade: () => void }) {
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
export function InternalModal({ v, onClose, onSaved }: { v: Pick<View, "internal" | "users" | "activityOk">; onClose: () => void; onSaved: () => void }) {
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
    const byId = new Map(v.users.map((u) => [u.id, u]));
    for (const [e, ids] of Object.entries(v.internal.emailIds ?? {})) if (!m.has(e)) m.set(e, ids.map((i) => byId.get(i)).filter((u): u is PfUser => !!u));
    return m;
  }, [v.users]);
  const byId = useMemo(() => new Map(v.users.map((u) => [u.id, u])), [v.users]);
  const fail = (e: unknown) => setMsg({ text: e instanceof Error ? e.message : "저장하지 못했습니다" });
  const who = (u?: PfUser) => (u ? `${pfLabel(u)} · ${u.school || typeLabel(u.accountType)}` : "");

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
      (u.name.toLowerCase().includes(t) || u.email.toLowerCase().includes(t) || (t.length >= 2 && u.school.toLowerCase().includes(t)) || String(u.id) === t.replace(/^#/, ""))).slice(0, 6);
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
      setMsg({ text: !toks.length ? "이메일이나 회원 번호를 적으세요." : dup ? "이미 목록에 있습니다." : "이메일 · 회원 번호 모양이 아닙니다. 학교는 적은 뒤 아래 목록에서 고르세요." });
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
      { text: `${e || pfLabel(u)} 을(를) 제외 계정에 넣었습니다.` });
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
            placeholder={"이메일 · 회원 번호를 붙여 넣으세요 — 여러 개 한 번에 (한 줄에 하나 또는 쉼표로)\n학교를 적으면 맞는 회원을 찾아 줍니다"} aria-label="제외할 계정" />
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
              return <span key={e} className={us.length ? "on" : ""} title={us.length ? us.map((u) => who(u)).join(", ") : "플랫폼에 아직 없는 주소"}>{e}{us.length ? ` · ${pfLabel(us[0])}` : ""}</span>;
            })}
            {parsed.newIds.map((id) => <span key={id} className={byId.has(id) ? "on" : ""}>#{id}{byId.get(id)?.name ? ` · ${byId.get(id)!.name}` : ""}</span>)}
            {parsed.bad.map((x) => <span key={x} className="bad" title="이메일 · 회원 번호가 아니라 넣지 않습니다">{x}</span>)}
          </div>
        )}
        {sugg.length > 0 && (
          <div className="pf-int-sugg" role="listbox" aria-label="찾은 계정">
            {sugg.map((u) => (
              <button key={u.id} type="button" className="pf-dr-row" disabled={busy} onClick={() => addUser(u)}>
                <span><b>{pfLabel(u)}</b><small>{u.email || u.school || typeLabel(u.accountType)} · #{u.id}</small></span><span className="r"><small>넣기 +</small></span>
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
        {field("names", "직원 이름 (다음 수집부터 반영)", "홍길동, Hong Gildong")}
        {field("prefixes", "테스트 계정 앞글자 (다음 수집부터 반영)", "teacher")}
        <button type="button" className="ed-btn" onClick={() => void saveRules()}>규칙 저장</button>
        {!v.activityOk && <p className="st">가입 · 이용권 숫자는 바로 빠집니다. 하루 접속자 · 수업 숫자는 수집기를 새 판(사람별 활동 포함)으로 바꾼 뒤부터 빠집니다.</p>}
        {kept.length > 0 && <p className="st">규칙에 걸리지만 회원으로 둔 계정 {kept.length}명</p>}
        {kept.map((u) => (
          <div key={u.id} className="pf-dr-row"><span><b>{pfLabel(u)}</b><small>{u.school || typeLabel(u.accountType)}</small></span>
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

/** 접속기록 점검(관리자) — 30일 사람별 · 90일 줄. 매달 한 번 보고 내려받아 둔다 */
function AccessLog() {
  const [d, setD] = useState<{ rows: AccessRow[]; people: { who: string; what: AccessWhat; c: number; rows: number }[] } | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => { api<NonNullable<typeof d>>("/api/ed/platform/access").then(setD, (e) => setErr(e instanceof Error ? e.message : "불러오지 못했습니다")); }, []);
  const who = useMemo(() => {
    const m = new Map<string, Partial<Record<AccessWhat, number>>>();
    for (const p of d?.people ?? []) m.set(p.who, { ...(m.get(p.who) ?? {}), [p.what]: p.c });
    return Array.from(m.entries());
  }, [d]);
  const cols: AccessWhat[] = ["view", "email", "consult_list", "consult_open", "consult_export"];
  return (
    <section className="pf-acc">
      <h2 className="pf-sec" title="누가 · 언제 · 어디서 · 무엇을 · 몇 건 봤는지. 고치거나 지울 수 없고 2년 보관합니다. 매달 한 번 훑어보고 내려받아 둡니다.">고객 정보 접속기록 <small>관리자만</small></h2>
      {err && <div className="ed-err">{err}</div>}
      {d && (
        <>
          <div className="pf-tools">
            <span className="pf-when">30일 사람별 횟수</span><span className="pf-sp" />
            <a className="ed-btn sm" href="/api/ed/platform/access?csv=1">내려받기</a>
          </div>
          <div className="pf-table">
            <div className="pf-tr hd acc"><span>누가</span>{cols.map((c) => <span key={c}>{ACCESS_LABEL[c]}</span>)}</div>
            {who.map(([w, m]) => (
              <div key={w} className="pf-tr acc"><span className="who">{w}</span>{cols.map((c) => <span key={c} className="num">{m[c] ?? "·"}</span>)}</div>
            ))}
            {!who.length && <div className="ed-empty">30일 기록 없음</div>}
          </div>
          <details className="pf-acc-rows">
            <summary>최근 줄 {d.rows.length}</summary>
            <div className="pf-table">
              {d.rows.map((r) => (
                <div key={r.id} className="pf-tr accr"><span>{mdhm(r.at)}</span><span>{r.who}</span><span>{ACCESS_LABEL[r.what] ?? r.what}{r.ref ? ` #${r.ref}` : ""}</span><span className="num">{r.n ?? ""}</span><span className="ip">{r.ip ?? ""}</span></div>
              ))}
            </div>
          </details>
        </>
      )}
    </section>
  );
}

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

