"use client";

// 현황 (/v3/now, 인사이트 첫 화면 2026-12-21) — 「오늘 무슨 일이 있나」.
//   머리 남색 띠 위: 숫자 넷(가입 · 방문 · 수업 중 · 이번 달 매출) + 하루 띠(0–24시, 가입 · 수업 · 결제가 점으로).
//   아래: 가입한 회원 · 수업한 반 · 매출로 이어지는 셋. 뷰어는 숫자만(사람 목록은 고객 응대와 같은 규칙).
//   10분 묶음(/api/ed/platform/now)이 오기 전에는 새벽 묶음으로 「어제 하루」를 정직하게 어제로 보인다.
//   움직임: 처음 그릴 때는 없다. 10분 묶음이 새로 들어오면 새 점만 떨어지고 바뀐 숫자만 한 번 오른다. 멈춤 단추 하나가 새로 고침과 움직임을 같이 멈춘다.
//   정의: lib/insight/metric-catalog.ts(today_* · in_class · revenue_month · convert_cand), 계산: lib/insight/now.ts
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import type { CalcInput, CostData, Settings } from "@/lib/insight/calc";
import { typeLabel, type PfClass, type PfDay, type PfInternal, type PfKit, type PfPass, type PfUser } from "@/lib/insight/words";
import type { WebView } from "@/lib/insight/vercel-web";
import { nowView, type LiveBundle, type NowEvent, type NowView } from "@/lib/insight/now";
import { METRIC, TODAY_RULE } from "@/lib/insight/metric-catalog";
import { pfGet } from "./pf-cache";
import { Plane, useSky } from "./flow-spine";
import { HowTo } from "./how-to";

interface Raw {
  latest: { takenAt: string; source: string; extra: { quality?: { openSessions: number; longSessions: number; medianMinutes: number | null } } } | null;
  users: PfUser[]; passes: PfPass[]; classes: PfClass[]; kits: PfKit[]; daily: PfDay[]; dailyCustomer?: PfDay[];
  prevScore: { c: Record<number, number>; u: Record<number, number> }; internal: PfInternal; me: { admin: boolean; canConsult: boolean };
}
interface Ins { settings: Settings; cost: { configured: boolean } & CostData }

const HOUR = 3_600_000, POLL = 3 * 60_000;
const n = (v: number) => Math.round(v).toLocaleString("ko-KR");
const won = (v: number) => (v >= 10_000 ? `${(v / 10_000).toLocaleString("ko-KR", { maximumFractionDigits: 1 })}만` : n(v));
const kst = (iso: string) => new Date(Date.parse(iso) + 9 * HOUR).toISOString();
const hm = (iso: string) => kst(iso).slice(11, 16);
const md = (d: string) => `${Number(d.slice(5, 7))}.${Number(d.slice(8, 10))}`;
const agoMin = (iso: string, now: number) => {
  const m = Math.max(0, Math.round((now - Date.parse(iso)) / 60_000));
  return m < 60 ? `${m}분 전` : m < 1440 ? `${Math.floor(m / 60)}시간 전` : `${md(kst(iso).slice(0, 10))} ${hm(iso)}`;
};
/** 받은 지 이만큼 지나면 받은 시각 글자만 노랗게 — 새벽 묶음 30시간, 10분 묶음 30분 */
const STALE = { daily: 30 * HOUR, live: 30 * 60_000 };

export default function Now() {
  const [raw, setRaw] = useState<Raw | null>(null);
  const [ins, setIns] = useState<Ins | null>(null);
  const [web, setWeb] = useState<{ d: string; visitors: number }[] | null>(null);
  const [live, setLive] = useState<LiveBundle | null>(null);
  const [err, setErr] = useState("");
  const [paused, setPaused] = useState(false);
  const [clock, setClock] = useState(() => Date.now());

  useEffect(() => {
    Promise.all([pfGet<Raw>("/api/ed/platform"), pfGet<Ins>("/api/ed/platform/insights")])
      .then(([r, i]) => { setRaw(r); setIns(i); }).catch((e) => setErr(e instanceof Error ? e.message : "불러오지 못했습니다"));
    pfGet<WebView>("/api/ed/platform/web").then((w) => {
      const f = w.configured ? w.projects.find((p) => p.name === "eduino-aiot-frontend") : undefined;
      setWeb(f?.daily ?? null);
    }).catch(() => setWeb(null));
  }, []);

  // 10분 묶음 — 화면이 보일 때만 묻는다. 멈춤이면 묻지 않는다
  useEffect(() => {
    let off = false;
    const get = () => { if (!document.hidden) void fetch("/api/ed/platform/now", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((d) => { if (!off && d) setLive(d.live); setClock(Date.now()); }).catch(() => {}); };
    get();
    if (paused) return () => { off = true; };
    const t = window.setInterval(get, POLL);
    document.addEventListener("visibilitychange", get);
    return () => { off = true; window.clearInterval(t); document.removeEventListener("visibilitychange", get); };
  }, [paused]);

  const v = useMemo<NowView | null>(() => {
    if (!raw?.latest || !ins) return null;
    const x: CalcInput & { takenAt: string; openSessions?: number } = {
      now: Date.parse(raw.latest.takenAt), takenAt: raw.latest.takenAt, openSessions: raw.latest.extra?.quality?.openSessions,
      users: raw.users, passes: raw.passes, classes: raw.classes, kits: raw.kits, daily: raw.dailyCustomer ?? raw.daily,
      internal: raw.internal, prevUserScore: raw.prevScore?.u ?? {}, quality: raw.latest.extra?.quality,
      cost: ins.cost.configured ? ins.cost : null, web: [], settings: ins.settings,
    };
    return nowView(x, web, live);
  }, [raw, ins, web, live]);

  const sky = useRef<HTMLDivElement>(null);
  useSky(sky);

  if (err) return <div className="ed-page pf nw-page"><div className="ed-err" role="alert">{err}</div></div>;
  const isLive = v?.mode === "live";
  const word = isLive ? "오늘" : "어제";
  const stale = v ? clock - Date.parse(v.at) > STALE[v.mode] : false;
  const people = raw?.me.canConsult ?? false;
  const M = METRIC;

  return (
    <div className="ed-page pf nw-page">
      <div ref={sky} className="fs-sky nw-sky">
        <div className="pf-head">
          <h1 className="ed-h1">현황</h1>
          {v && <span className={`pf-when${stale ? " warn" : ""}`} title={TODAY_RULE}>
            {isLive ? <><i className={`nw-beat${paused ? " off" : ""}`} />{agoMin(v.at, clock)} 받음</> : <>{md(v.day)} 하루 · {md(kst(v.at).slice(0, 10))} {hm(v.at)} 받음</>}
          </span>}
          <span className="pf-sp" />
          <HowTo on="now" />
          {isLive && <button type="button" className="ed-btn sm" aria-pressed={paused} onClick={() => setPaused((p) => !p)}>{paused ? "다시 받기" : "멈춤"}</button>}
        </div>

        {!v ? <div className="nw-wait" aria-hidden="true" /> : <>
          <Stages v={v} word={word} live={isLive} still={paused} />
        </>}
      </div>

      {v && <div className="nw-low">
        {people && <section className="nw-col">
          <h2>{word} 가입 <b>{v.signups.length}</b></h2>
          {v.signups.length === 0 ? <p className="nw-none">없음</p> : <ol className="nw-list">
            {v.signups.map((s) => <li key={s.id}><b>회원 #{s.id}</b><span>{typeLabel(s.type)}{s.school ? ` · ${s.school}` : ""}</span><time>{hm(s.at)}</time></li>)}
          </ol>}
        </section>}
        {people && <section className="nw-col">
          <h2>{isLive ? "수업 중인 반" : `${word} 수업한 반`} <b>{v.classes.length}</b></h2>
          {v.classes.length === 0 ? <p className="nw-none">없음</p> : <ol className="nw-list">
            {v.classes.map((c) => <li key={c.key}><b>{c.name || "이름 없는 반"}</b><span>선생님 #{c.teacher}</span>
              <time>{isLive ? `${Math.max(0, Math.round((Date.parse(v.at) - Date.parse(c.at)) / 60_000))}분째` : hm(c.at)}</time></li>)}
          </ol>}
        </section>}
        <section className="nw-col nw-money">
          <h2>매출로 이어지는 것</h2>
          <Link href="/v3/consult#act-convert" className="nw-go" title={M.convert_cand.how}><b>{n(v.convert)}</b><span>유료 전환 후보</span></Link>
          <Link href="/v3/consult#act-expiring" className="nw-go" title={M.soon.how}><b>{n(v.soon)}</b><span>14일 안 만료{v.soonWon > 0 ? ` · 연장 ${won(v.soonWon)}원` : ""}</span></Link>
          <Link href="/v3/consult#act-idle_paid" className="nw-go" title={M.paid_idle.how}><b>{n(v.idle)}</b><span>유료인데 한 달째 미접속</span></Link>
        </section>
      </div>}
    </div>
  );
}

// ── 구간 줄기 — 방문 → 가입 → 수업 → 매출 네 구간을 노란 줄기 하나로 잇고, 숫자마다 바로 아래 제 그림을 단다 ──
//   숫자는 줄기의 마디 위에, 마디에서 가는 점선이 그 구간의 그림(7일 방문 막대 · 0–24시 가입 점 · 수업 띠 · 이번 달 매출 곡선)으로 내려간다.
//   움직임: 처음 그릴 때는 없다. 새로 들어온 점만 떨어지고, 바뀐 숫자만 한 번 오른다(멈춤 · 동작 줄이기면 없음).
const W = 1200, CW = 300, PAD = 30, GW = 240, GY0 = 226, GY1 = 284, H = 312;
const NODE = [178, 150, 118, 84];
const TIP = { x: 1168, y: 58 };

/** 노드를 지나는 부드러운 줄기(캐트멀–롬 → 베지어) */
function trailPath(pts: { x: number; y: number }[]) {
  let d = `M${pts[0].x} ${pts[0].y}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
    const c1 = { x: p1.x + (p2.x - p0.x) / 6, y: p1.y + (p2.y - p0.y) / 6 }, c2 = { x: p2.x - (p3.x - p1.x) / 6, y: p2.y - (p3.y - p1.y) / 6 };
    d += ` C${c1.x.toFixed(1)} ${c1.y.toFixed(1)} ${c2.x.toFixed(1)} ${c2.y.toFixed(1)} ${p2.x} ${p2.y}`;
  }
  return d;
}

/** 값이 바뀌면 한 번 오르는 숫자(처음 그릴 때는 그대로) */
function useBump(value: number | null) {
  const prev = useRef<number | null | undefined>(undefined);
  const [bump, setBump] = useState(0);
  useEffect(() => { if (prev.current !== undefined && prev.current !== value) setBump((b) => b + 1); prev.current = value; }, [value]);
  return bump;
}

function Num({ i, label, value, unit, tip, money, fmt = n }: { i: number; label: string; value: number | null; unit: string; tip: string; money?: boolean; fmt?: (v: number) => string }) {
  const bump = useBump(value);
  const x = i * CW + PAD, y = NODE[i];
  return (
    <g className={`nw-st${money ? " money" : ""}`}>
      <title>{tip}</title>
      <text x={x} y={y - 84} className="nw-l">{label}</text>
      <text key={bump} x={x} y={y - 32} className={`nw-v${bump ? " up" : ""}`}>{value === null ? <tspan className="u">없음</tspan> : <>{fmt(value)}<tspan className="u" dx={5}>{unit}</tspan></>}</text>
    </g>
  );
}

const hourX = (i: number, iso: string) => { const k = kst(iso); const h = Number(k.slice(11, 13)) + Number(k.slice(14, 16)) / 60; return i * CW + PAD + (h / 24) * GW; };

function Stages({ v, word, live, still }: { v: NowView; word: string; live: boolean; still: boolean }) {
  const M = METRIC;
  // 새로 들어온 점만 떨어뜨린다 — 처음 그림에는 없다
  const seen = useRef<Set<string> | null>(null);
  const key = (e: NowEvent) => `${e.kind}@${e.at}`;
  const fresh = new Set<string>();
  if (seen.current && !still) for (const e of v.events) if (!seen.current.has(key(e))) fresh.add(key(e));
  useEffect(() => { seen.current = new Set(v.events.map(key)); }, [v.events]);
  let drop = 0;
  const dot = (i: number, e: NowEvent, y: number, cls: string) => {
    const f = fresh.has(key(e)) && drop < 12, d = f ? drop++ : 0;
    return <circle key={`${key(e)}-${i}`} cx={hourX(i, e.at)} cy={y} r={4.5} className={`nw-dot ${cls}${f ? " drop" : ""}`} style={f ? { animationDelay: `${d * 60}ms` } : undefined}><title>{hm(e.at)}</title></circle>;
  };

  const nodes = NODE.map((y, i) => ({ x: i * CW + 12, y }));
  const path = trailPath([...nodes, TIP]);
  const ang = (Math.atan2(TIP.y - nodes[3].y, TIP.x - nodes[3].x) * 180) / Math.PI;
  const strip = (i: number) => {
    const x0 = i * CW + PAD, y = 262;
    return <>
      <line x1={x0} x2={x0 + GW} y1={y} y2={y} className="nw-base" />
      {[0, 12, 24].map((h) => <text key={h} x={x0 + (h / 24) * GW} y={H - 6} className="nw-hr" textAnchor={h === 0 ? "start" : h === 24 ? "end" : "middle"}>{h}시</text>)}
      {live && <line x1={hourX(i, v.at)} x2={hourX(i, v.at)} y1={y - 16} y2={y + 10} className="nw-now" />}
    </>;
  };

  // ① 방문 — 7일 막대(그날만 밝게)
  const vmax = Math.max(1, ...v.visits7.map((d) => d.v ?? 0));
  const bw = (GW - 6 * 8) / 7;
  // ④ 매출 — 이번 달 하루씩 쌓인 곡선 · 목표 선
  const top = Math.max(1, v.target ?? 0, v.cum[v.cum.length - 1] ?? 0) * 1.08;
  const mx = (d: number) => 3 * CW + PAD + (d / Math.max(1, v.dim - 1)) * GW, my = (val: number) => GY1 - (val / top) * (GY1 - GY0);
  const line = v.cum.map((c, d) => `${d ? "L" : "M"}${mx(d).toFixed(1)} ${my(c).toFixed(1)}`).join(" ");
  const last = v.cum.length - 1;

  return (
    <svg className="nw-stage" viewBox={`0 0 ${W} ${H}`} role="img"
      aria-label={`${word} 방문 ${v.visitors ?? "모름"} · 가입 ${v.signups.length} · 수업 ${v.open ?? "모름"} · 이번 달 매출 추정 ${n(v.revenueMonth)}원`}>
      <defs>
        <linearGradient id="nw-tr" x1="0" x2="1" y1="0" y2="0"><stop offset="0" stopColor="#ffc72c" stopOpacity=".25" /><stop offset="1" stopColor="#ffc72c" /></linearGradient>
        <linearGradient id="nw-ar" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#ffc72c" stopOpacity=".28" /><stop offset="1" stopColor="#ffc72c" stopOpacity="0" /></linearGradient>
      </defs>
      {/* 구간 사이 가는 선, 그림 칸에만 */}
      {[1, 2, 3].map((k) => <line key={k} x1={k * CW} x2={k * CW} y1={GY0 - 8} y2={H - 2} className="nw-sep" />)}
      {/* 줄기 */}
      <path d={path} className="nw-glow" />
      <path d={path} className="nw-trail" stroke="url(#nw-tr)" />
      <g transform={`translate(${TIP.x} ${TIP.y}) rotate(${ang.toFixed(1)})`} className="fs-plane"><Plane /></g>
      {nodes.map((p, i) => <g key={i}>
        <line x1={p.x} x2={p.x} y1={p.y + 6} y2={GY0 - 12} className="nw-drop" />
        <circle cx={p.x} cy={p.y} r={4} className={`nw-node${i === 3 ? " money" : ""}`} />
      </g>)}

      <Num i={0} label={`${word} 방문`} value={v.visitors} unit="명" tip={`${M.today_visit.how}, ${M.today_visit.out}`} />
      <Num i={1} label={`${word} 가입`} value={v.signups.length} unit="명" tip={M.today_signup.how} />
      <Num i={2} label={live ? "지금 수업 중" : "받을 때 열려 있던 수업"} value={v.open} unit="반" tip={M.in_class.how} />
      <Num i={3} label="이번 달 매출 · 추정" value={v.revenueMonth} unit="원" money fmt={won} tip={`${M.revenue_month.how} · ${M.revenue_month.out}`} />

      {/* ① 7일 방문 */}
      {v.visits7.map((d, k) => {
        const h = d.v === null ? 0 : Math.max(2, (d.v / vmax) * (GY1 - GY0));
        return <rect key={d.d} x={PAD + k * (bw + 8)} y={GY1 - h} width={bw} height={h} rx={3} className={`nw-bar${k === 6 ? " on" : ""}`}><title>{`${md(d.d)} ${d.v === null ? "기록 없음" : `${d.v}명`}`}</title></rect>;
      })}
      <line x1={PAD} x2={PAD + GW} y1={GY1 + 0.5} y2={GY1 + 0.5} className="nw-base" />
      <text x={PAD} y={H - 6} className="nw-hr">7일</text>
      {v.visitorsPrev !== null && <text x={PAD + GW} y={H - 6} className="nw-hr" textAnchor="end">전날 {n(v.visitorsPrev)}</text>}

      {/* ② 가입, 0–24시 */}
      {strip(1)}
      {v.events.filter((e) => e.kind === "signup").map((e) => dot(1, e, 262, "signup"))}

      {/* ③ 수업, 열린 수업은 시작부터 지금까지 띠, 나머지는 시작 점 */}
      {strip(2)}
      {live && v.classes.map((c) => <rect key={c.key} x={hourX(2, c.at)} y={258} width={Math.max(4, hourX(2, v.at) - hourX(2, c.at))} height={8} rx={4} className="nw-open"><title>{`${c.name} · ${hm(c.at)}부터`}</title></rect>)}
      {v.events.filter((e) => e.kind === "class").map((e) => dot(2, e, 262, "class"))}
      {!live && <text x={2 * CW + PAD + GW} y={GY0 + 4} className="nw-hr" textAnchor="end">{word} 수업한 반 {v.classes.length}</text>}

      {/* ④ 매출, 이번 달 곡선 · 목표 · 그날 결제 */}
      {v.target && <><line x1={mx(0)} x2={mx(v.dim - 1)} y1={my(v.target)} y2={my(v.target)} className="nw-goal" /><text x={mx(v.dim - 1)} y={my(v.target) - 5} className="nw-hr goal" textAnchor="end">목표 {won(v.target)}</text></>}
      {last >= 0 && <><path d={`${line} L${mx(last).toFixed(1)} ${GY1} L${mx(0).toFixed(1)} ${GY1} Z`} fill="url(#nw-ar)" />
        <path d={line} className="nw-cum" /><circle cx={mx(last)} cy={my(v.cum[last])} r={4} className="nw-node money" /></>}
      <line x1={mx(0)} x2={mx(v.dim - 1)} y1={GY1 + 0.5} y2={GY1 + 0.5} className="nw-base" />
      <text x={mx(0)} y={H - 6} className="nw-hr">1일</text>
      <text x={mx(v.dim - 1)} y={H - 6} className="nw-hr" textAnchor="end">{word} 결제 {v.paid.n}건{v.paid.won ? ` · ${won(v.paid.won)}원` : ""}</text>
      {v.events.filter((e) => e.kind === "sale").map((e, k) => {
        const f = fresh.has(key(e)) && drop < 12, d = f ? drop++ : 0;
        return <circle key={`${key(e)}-${k}`} cx={mx(last)} cy={my(v.cum[last] ?? 0)} r={9} className={`nw-ping${f ? " drop" : ""}`} style={f ? { animationDelay: `${d * 60}ms` } : undefined} />;
      }).slice(0, 1)}
    </svg>
  );
}
