"use client";

// 핵심 지표 (/v3/pulse, 인사이트 첫 화면) — 매주 볼 숫자 다섯과 그 근거.
//   2026-12-17 개편: 숫자는 계산한 것이라 근거가 함께 있어야 한다 — 숫자를 고르면 아래에
//     계산식 · 출처 · 뺀 것 · 검산(명단 합 = 숫자) · 30일 추이 · 명단(앞 8건, 나머지는 「전체 데이터」에서 같은 조건으로)
//   팀 미션 · 연락 목록은 「고객 응대」(components/ed/outreach.tsx), 제품 · 지역 지도는 「분석 › 콘텐츠」로 옮겼다.
//   계산: lib/platform-calc.ts(compute) — 분석 · 비용 화면과 같은 식
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { compute, type CalcInput, type CostData, type Settings } from "@/lib/platform-calc";
import { computePulse, type ContactStats } from "@/lib/platform-pulse";
import { isInternal, passState, type PfClass, type PfDay, type PfInternal, type PfKit, type PfPass, type PfUser } from "@/lib/platform-words";
import { shortKit } from "@/lib/platform-map";
import { api, useToast } from "../ui";
import { Glossary } from "../platform-help";
import { RequestUpload } from "../request-upload";
import { Chart, Num, SrcBadge, type Source } from "../charts";
import { FlowBoard } from "../flow-board";
import { flowModel } from "@/lib/platform-flow";
import type { WebView } from "@/lib/vercel-web";

interface Raw {
  latest: { takenAt: string; source: string; totals?: Record<string, number>; extra: { quality?: { openSessions: number; longSessions: number; medianMinutes: number | null } } } | null;
  prev: { totals: Record<string, number> } | null;
  users: PfUser[]; passes: PfPass[]; classes: PfClass[]; kits: PfKit[]; daily: PfDay[]; dailyCustomer?: PfDay[]; activityOk?: boolean;
  prevScore: { c: Record<number, number>; u: Record<number, number> }; internal: PfInternal; me: { admin: boolean; canConsult: boolean };
}
interface Ins { settings: Settings; cost: { configured: boolean } & CostData; admin: boolean }

type Key = "active7" | "soon" | "before" | "s14" | "cost";
interface Ev {
  key: Key; label: string; value: number; unit: string; fmt: (v: number) => string; sub: string; warn?: boolean; prev?: number; good?: "up" | "down";
  how: string; src: Source[]; out: string; check: { ok: boolean; text: string };
  trend?: { title: string; labels: string[]; values: number[]; kind: "line" | "bar"; note?: string };
  cols: string[]; rows: { k: string | number; uid?: number; cells: React.ReactNode[] }[]; more: string; moreLabel: string;
}

const DAY = 86_400_000;
const n = (v: number) => Math.round(v).toLocaleString("ko-KR");
const kstIso = (iso: string) => new Date(Date.parse(iso) + 9 * 3_600_000).toISOString();
const kst = (iso: string) => { const s = kstIso(iso); return `${s.slice(5, 7)}.${s.slice(8, 10)} ${s.slice(11, 16)}`; };
const md = (iso: string | null) => (iso ? `${kstIso(iso).slice(5, 7)}.${kstIso(iso).slice(8, 10)}` : "—");
const ago = (iso: string | null, now: number) => {
  if (!iso) return "없음";
  const d = Math.floor((now - Date.parse(iso)) / DAY);
  return d <= 0 ? "오늘" : d === 1 ? "어제" : `${d}일 전`;
};
const dday = (iso: string | null, now: number) => {
  if (!iso) return "";
  const d = Math.ceil((Date.parse(iso) - now) / DAY);
  return d < 0 ? `${-d}일 지남` : d === 0 ? "오늘" : `D-${d}`;
};
const ALL = "/v3/platform";

export default function Pulse() {
  const [raw, setRaw] = useState<Raw | null>(null);
  const [ins, setIns] = useState<Ins | null>(null);
  const [cs, setCs] = useState<ContactStats | null>(null);
  const [web7, setWeb7] = useState<number | null>(null);
  const [err, setErr] = useState("");
  const [sel, setSel] = useState<Key>("active7");
  const [toast, show] = useToast();
  const load = async () => {
    try {
      const [r, i, c] = await Promise.all([api<Raw>("/api/ed/platform"), api<Ins>("/api/ed/platform/insights"), api<ContactStats>("/api/ed/platform/contact").catch(() => null)]);
      setRaw(r); setIns(i); setCs(c); setErr("");
    } catch (e) { setErr(e instanceof Error ? e.message : "불러오지 못했습니다"); }
  };
  useEffect(() => { void load(); }, []);
  useEffect(() => {
    try { const k = new URLSearchParams(window.location.search).get("k"); if (k && ["active7", "soon", "before", "s14", "cost"].includes(k)) setSel(k as Key); } catch { /* 주소 없음 */ }
    api<WebView>("/api/ed/platform/web").then((w) => {
      const f = w.configured ? w.projects.find((p) => p.name === "eduino-aiot-frontend") : undefined;
      setWeb7(f?.v7 ? f.v7.visitors : null);
    }).catch(() => setWeb7(null));
  }, []);

  const input = useMemo<CalcInput | null>(() => (raw?.latest && ins ? {
    now: Date.parse(raw.latest.takenAt), users: raw.users, passes: raw.passes, classes: raw.classes, kits: raw.kits, daily: raw.dailyCustomer ?? raw.daily,
    internal: raw.internal, prevUserScore: raw.prevScore.u, quality: raw.latest.extra.quality,
    cost: ins.cost.configured ? ins.cost : null, web: [], settings: ins.settings,
  } : null), [raw, ins]);
  const C = useMemo(() => (input ? compute(input) : null), [input]);
  const P = useMemo(() => (input && C ? computePulse(input, C, cs) : null), [input, C, cs]);
  const flow = useMemo(() => (input && P ? flowModel(input, P.acts, cs, web7) : null), [input, P, cs, web7]);

  const evs = useMemo<Ev[] | null>(() => {
    if (!raw?.latest || !C) return null;
    const now = Date.parse(raw.latest.takenAt);
    const people = raw.users.filter((u) => !u.deletedAt && !isInternal(u, raw.internal));
    const ids = new Set(people.map((u) => u.id));
    const byId = new Map(raw.users.map((u) => [u.id, u]));
    const kit = new Map(raw.kits.map((k) => [k.id, k.name]));
    const kitOf = (id: number) => (id ? shortKit(kit.get(id) ?? `키트 ${id}`) : "키트 고르기 전");
    const internalN = raw.users.filter((u) => !u.deletedAt && isInternal(u, raw.internal)).length;
    const out = `내부 계정 ${internalN}명 · 탈퇴 회원`;
    const daily = (raw.dailyCustomer ?? raw.daily).slice(-30);
    const dl = daily.map((d) => `${d.d.slice(5, 7)}.${d.d.slice(8, 10)}`);
    const dailyNote = raw.activityOk ? undefined : "날짜별 숫자는 내부 계정 포함";
    const T = raw.prev?.totals;
    // 검산 — 화면에서 다시 센 명단을 「서버가 수집 때 따로 센 숫자」 · 「날짜별 기록」과 견준다
    const L = raw.latest.totals ?? {};
    const vs = (mine: number, theirs: number | undefined, what: string, unit: string) => theirs === undefined
      ? { ok: true, text: `명단 ${n(mine)}${unit}` }
      : { ok: mine === theirs, text: `명단 ${n(mine)}${unit} · ${what} ${n(theirs)}${unit}` };
    const who = (u: PfUser | undefined) => <span className="who"><b>{u?.name || "(이름 없음)"}</b><small>{u?.school || "—"}</small></span>;

    const a7 = people.filter((u) => u.lastLoginAt && now - Date.parse(u.lastLoginAt) <= 7 * DAY)
      .sort((a, b) => Date.parse(b.lastLoginAt!) - Date.parse(a.lastLoginAt!));
    const ps = raw.passes.filter((p) => ids.has(p.userId)).map((p) => ({ p, s: passState(p, now) }));
    const soon = ps.filter((x) => x.s === "soon").sort((a, b) => Date.parse(a.p.expiresAt!) - Date.parse(b.p.expiresAt!));
    const before = ps.filter((x) => x.s === "before").sort((a, b) => Date.parse(a.p.activateBy!) - Date.parse(b.p.activateBy!));
    const s14 = people.filter((u) => u.s14 > 0).sort((a, b) => b.s14 - a.s14);
    const s14n = s14.reduce((a, u) => a + u.s14, 0);
    const parts = C.cost.parts;
    const partSum = parts.reduce((a, r) => a + r.krw, 0);
    const months = C.cost.monthsCost;

    return [
      {
        key: "active7", label: "최근 7일 접속", value: C.active7, unit: "명", fmt: n, sub: `회원 ${n(C.people)}명의 ${Math.round((C.active7 / Math.max(1, C.people)) * 100)}%`,
        prev: T?.active7, good: "up",
        how: "마지막 로그인이 7일 안인 회원", src: ["AWS DB"], out,
        check: vs(a7.length, L.active7, "서버 집계", "명"),
        trend: { title: "하루 접속자", labels: dl, values: daily.map((d) => d.active), kind: "line", note: dailyNote },
        cols: ["회원", "마지막 접속"], rows: a7.map((u) => ({ k: u.id, uid: u.id, cells: [who(u), ago(u.lastLoginAt, now)] })),
        more: `${ALL}?tab=people&f=active7`, moreLabel: "회원 표",
      },
      {
        key: "soon", label: "2주 안 만료", value: soon.length, unit: "건", fmt: n, sub: "연장 연락 대상", warn: soon.length > 0,
        prev: T?.soon, good: "down",
        how: "이용 중이고 만료가 14일 안인 이용권", src: ["AWS DB"], out,
        check: vs(soon.length, L.soon, "서버 집계", "건"),
        cols: ["회원", "키트", "만료"], rows: soon.map((x) => ({ k: x.p.id, uid: x.p.userId, cells: [who(byId.get(x.p.userId)), kitOf(x.p.kitId), <b key="d" className="warn">{dday(x.p.expiresAt, now)} · {md(x.p.expiresAt)}</b>] })),
        more: `${ALL}?tab=passes&f=soon`, moreLabel: "이용권 표",
      },
      {
        key: "before", label: "받고 시작 안 함", value: before.length, unit: "건", fmt: n, sub: "시작 안내 대상", warn: before.length > 0,
        prev: T?.before, good: "down",
        how: "받고 「사용」을 안 누른 이용권(시작 기한 안)", src: ["AWS DB"], out,
        check: vs(before.length, L.before, "서버 집계", "건"),
        cols: ["회원", "키트", "시작 기한"], rows: before.map((x) => ({ k: x.p.id, uid: x.p.userId, cells: [who(byId.get(x.p.userId)), kitOf(x.p.kitId), dday(x.p.activateBy, now)] })),
        more: `${ALL}?tab=passes&f=before`, moreLabel: "이용권 표",
      },
      {
        key: "s14", label: "14일 수업", value: s14n, unit: "회", fmt: n, sub: `수업한 회원 ${n(s14.length)}명`,
        how: "회원마다 최근 14일 수업 횟수를 더함", src: ["AWS DB"], out,
        check: vs(s14n, raw.activityOk ? (raw.dailyCustomer ?? raw.daily).slice(-14).reduce((a, d) => a + d.sessions, 0) : undefined, "날짜별 합", "회"),
        trend: { title: "하루 수업", labels: dl, values: daily.map((d) => d.sessions), kind: "bar", note: dailyNote },
        cols: ["회원", "14일 수업"], rows: s14.map((u) => ({ k: u.id, uid: u.id, cells: [who(u), `${n(u.s14)}회`] })),
        more: `${ALL}?tab=people&f=s14`, moreLabel: "회원 표",
      },
      {
        key: "cost", label: "회원 1명당 월 비용", value: C.cost.perActive, unit: "원", fmt: n, sub: `한 달 ${n(C.cost.month)}원 ÷ ${n(C.active30)}명`,
        how: "한 달 운영비 ÷ 30일 안에 접속한 회원", src: ins?.cost.configured ? ["Vercel", "직접 입력"] : ["직접 입력"], out: `${out} · ${C.cost.basis}`,
        check: { ok: Math.abs(partSum - C.cost.month) < 100, text: `항목 ${parts.length}개 합 ${n(partSum)}원 · 운영비 ${n(C.cost.month)}원` },
        trend: months.length ? { title: "월별 운영비", labels: months.map((m) => `${m.m.slice(2, 4)}.${m.m.slice(5, 7)}${m.partial ? " 추정" : ""}`), values: months.map((m) => m.aws + m.vercel), kind: "bar" } : undefined,
        cols: ["항목", "구분", "한 달"], rows: parts.map((r) => ({ k: r.label, cells: [<span key="l" className="who"><b>{r.label}</b></span>, r.kind === "fixed" ? "고정" : "변동", `${n(r.krw)}원`] })),
        more: `${ALL}?tab=cost`, moreLabel: "비용 표",
      },
    ];
  }, [raw, C, ins]);

  if (err) return <div className="ed-page pf kp lin"><h1 className="ed-h1">핵심 지표</h1><div className="ed-err">{err}</div></div>;
  if (!raw || !ins) return <div className="ed-page pf kp lin"><h1 className="ed-h1">핵심 지표</h1><div className="ed-empty">불러오는 중</div></div>;
  if (!raw.latest || !C || !evs) return (
    <div className="ed-page pf kp lin"><h1 className="ed-h1">핵심 지표</h1>
      <div className="pf-empty"><b>플랫폼 데이터가 아직 없습니다.</b><p>매일 새벽 4시 플랫폼 수집기가 보내면 나타납니다.</p></div></div>
  );
  const stale = Math.floor((Date.now() - Date.parse(raw.latest.takenAt)) / DAY);
  const E = evs.find((e) => e.key === sel) ?? evs[0];
  const pick = (k: Key) => {
    setSel(k);
    try { const u = new URL(window.location.href); u.searchParams.set("k", k); window.history.replaceState(null, "", u); } catch { /* 주소 없음 */ }
  };

  return (
    <div className="ed-page pf kp lin">
      <div className="pf-head">
        <h1 className="ed-h1">핵심 지표</h1>
        <span className="pf-when">{kst(raw.latest.takenAt)} 기준 · {raw.latest.source === "collector" ? "수집기" : "올린 파일"}</span>
        {stale >= 2 && <span className="pf-old" role="status" title="플랫폼 쪽 수집기가 돌고 있는지 확인하세요">{stale}일 지남</span>}
        <span className="pf-sp" />
        <Glossary />
      </div>
      {ins.admin && !(ins.settings.priceRows ?? []).length && (
        <RequestUpload big kits={raw.kits} internal={raw.internal} onDone={(t) => { show(t); void load(); }} />
      )}

      <div className="kp-nums" role="tablist" aria-label="핵심 지표 다섯">
        {evs.map((e) => {
          const d = e.prev !== undefined ? e.value - e.prev : 0;
          const good = d > 0 ? e.good === "up" : e.good === "down";
          return (
            <button key={e.key} type="button" role="tab" aria-selected={e.key === E.key} className={`kp-num${e.key === E.key ? " on" : ""}${e.warn ? " warn" : ""}`}
                    onClick={() => pick(e.key)} title={`${e.how} — 누르면 근거`}>
              <b className="tn"><Num v={e.fmt(e.value)} /><small>{e.unit}</small>
                {e.prev !== undefined && d !== 0 && <em className={`pf-d ${good ? "good" : "bad"}`} title="지난 수집과 견줌">{d > 0 ? "▲" : "▼"} {n(Math.abs(d))}</em>}</b>
              <span>{e.label}</span>
              <small>{e.sub}</small>
            </button>
          );
        })}
      </div>

      <section className="kp-why" role="tabpanel" aria-label={`${E.label} 근거`}>
        <div className="kp-how">
          <h2>{E.label} <small>근거</small></h2>
          <dl>
            <dt>계산</dt><dd>{E.how}</dd>
            <dt>출처</dt><dd>{E.src.map((s) => <SrcBadge key={s} src={s} />)}<span className="kp-at">{kst(raw.latest.takenAt)}</span></dd>
            <dt>뺀 것</dt><dd title={E.out}>{E.out.split(" · ").slice(0, 2).join(" · ")}</dd>
            <dt>검산</dt><dd className={E.check.ok ? "ok" : "bad"} title={E.check.ok ? "두 길로 센 숫자가 같아요" : "14일 경계 · 수집 시각 차이로 조금 다를 수 있어요"}>{E.check.text} {E.check.ok ? "✓" : "· 차이 있음"}</dd>
          </dl>
        </div>
        {E.trend ? (
          <div className="kp-chart">
            <h2>{E.trend.title} <small>{E.trend.note ?? (E.key === "cost" ? "최근 6달" : "최근 30일")}</small></h2>
            <Chart kind={E.trend.kind} labels={E.trend.labels} height={200} ariaLabel={`${E.trend.title} 추이`}
                   series={[{ name: E.trend.title, values: E.trend.values, area: E.trend.kind === "line" }]} fmt={(v) => n(v)} />
          </div>
        ) : <div className="kp-chart none"><p>날짜별 기록이 없는 숫자예요 — 명단이 근거입니다.</p></div>}
      </section>

      <section className="kp-list" aria-label={`${E.label} 명단`}>
        <h2>명단 <small>{n(E.rows.length)}건</small><Link href={E.more} className="kp-more">{E.moreLabel}에서 모두 보기 →</Link></h2>
        <div className="pf-table" data-user-text>
          <div className={`pf-tr hd kp c${E.cols.length}`}>{E.cols.map((c) => <span key={c}>{c}</span>)}</div>
          {E.rows.length === 0 && <div className="ed-empty pf-none">없습니다</div>}
          {E.rows.slice(0, 8).map((r) => r.uid ? (
            <Link key={r.k} href={`${ALL}?tab=people&u=${r.uid}`} className={`pf-tr kp c${E.cols.length} row`}>{r.cells.map((c, i) => <span key={i}>{c}</span>)}</Link>
          ) : (
            <div key={r.k} className={`pf-tr kp c${E.cols.length}`}>{r.cells.map((c, i) => <span key={i}>{c}</span>)}</div>
          ))}
        </div>
      </section>

      {flow && P && (
        <section className="kp-flow" aria-label="회원 흐름">
          <h2 title="노드를 누르면 그 목록으로">회원 흐름</h2>
          <FlowBoard model={flow} lines={P.lines} note="회원 숫자 매일 새벽 4시 · 연락은 바로" />
        </section>
      )}
      {toast}
    </div>
  );
}
