"use client";

// 연락할 회원 (인사이트 › 고객 응대) — 옛 「요약」에 있던 팀 미션 · 이번 달 목표 · 오늘 연락할 회원 · 배지 · 이번 주 기여.
//   2026-12-17: 「핵심 지표」는 숫자와 근거만 두고, 사람이 움직이는 일(연락)은 고객 응대로 모았다.
//   계산: lib/insight/pulse.ts. 연락 기록: /api/ed/platform/contact (0055)
import { useCallback, useEffect, useMemo, useState } from "react";
import { compute, type CalcInput, type CostData, type Settings, type Targets } from "@/lib/insight/calc";
import { ACT_LABEL, computePulse, type Act, type ActKind, type ContactStats } from "@/lib/insight/pulse";
import type { PfClass, PfDay, PfInternal, PfKit, PfPass, PfUser } from "@/lib/insight/words";
import { api, Modal, useToast } from "@/components/common/ui";
import { pfGet } from "./pf-cache";
import { FlowSpine } from "./flow-spine";
import { flowModel } from "@/lib/insight/flow";
import type { WebView } from "@/lib/insight/vercel-web";
import { Num } from "./charts";
import { OpsStrip } from "./ops-strip";
import { UsageSheet } from "./usage-sheet";

interface Raw {
  latest: { takenAt: string; source: string; extra: { quality?: { openSessions: number; longSessions: number; medianMinutes: number | null } } } | null;
  users: PfUser[]; passes: PfPass[]; classes: PfClass[]; kits: PfKit[]; daily: PfDay[]; dailyCustomer?: PfDay[];
  prevScore: { c: Record<number, number>; u: Record<number, number> }; internal: PfInternal; me: { admin: boolean; canConsult: boolean };
}
interface Ins { settings: Settings; cost: { configured: boolean } & CostData; admin: boolean }
const RESULTS: { v: string; label: string }[] = [
  { v: "done", label: "연락함" }, { v: "noanswer", label: "부재" }, { v: "interested", label: "관심 있음" }, { v: "bought", label: "구매함" }, { v: "declined", label: "거절" },
];
const won = (v: number) => `${Math.round(v).toLocaleString("ko-KR")}원`;

export function Outreach() {
  const [raw, setRaw] = useState<Raw | null>(null);
  const [ins, setIns] = useState<Ins | null>(null);
  const [cs, setCs] = useState<ContactStats | null>(null);
  const [err, setErr] = useState("");
  const [goalOpen, setGoalOpen] = useState(false);
  const [party, setParty] = useState(0);
  const [toast, show] = useToast();
  const [web7, setWeb7] = useState<number | null>(null);
  const [sheet, setSheet] = useState<number | null>(null); // 사용 요약을 연 회원
  const load = useCallback(async (fresh = true) => {
    try {
      const o = { fresh };
      const [r, i, c] = await Promise.all([pfGet<Raw>("/api/ed/platform", o), pfGet<Ins>("/api/ed/platform/insights", o), pfGet<ContactStats>("/api/ed/platform/contact", o).catch(() => null)]);
      setRaw(r); setIns(i); setCs(c); setErr("");
    } catch (e) { setErr(e instanceof Error ? e.message : "불러오지 못했습니다"); }
  }, []);
  useEffect(() => { void load(false); }, [load]);
  useEffect(() => {
    pfGet<WebView>("/api/ed/platform/web").then((w) => {
      const f = w.configured ? w.projects.find((p) => p.name === "eduino-aiot-frontend") : undefined;
      setWeb7(f?.v7 ? f.v7.visitors : null);
    }).catch(() => setWeb7(null));
  }, []);
  // 다른 팀원이 남긴 연락도 보이게 — 화면이 보이는 동안 45초마다
  useEffect(() => {
    const t = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      pfGet<ContactStats>("/api/ed/platform/contact", { fresh: true }).then(setCs).catch(() => {});
    }, 45_000);
    return () => clearInterval(t);
  }, []);

  const input = useMemo<CalcInput | null>(() => (raw?.latest && ins ? {
    now: Date.parse(raw.latest.takenAt), users: raw.users, passes: raw.passes, classes: raw.classes, kits: raw.kits, daily: raw.dailyCustomer ?? raw.daily,
    internal: raw.internal, prevUserScore: raw.prevScore.u, quality: raw.latest.extra.quality,
    cost: ins.cost.configured ? ins.cost : null, web: [], settings: ins.settings,
  } : null), [raw, ins]);
  const C = useMemo(() => (input ? compute(input) : null), [input]);
  // 흐름 줄기의 「만료 임박」 같은 노드에서 오면(#act-…) 목록이 그려진 뒤 그 묶음으로
  useEffect(() => {
    if (!raw || !window.location.hash.startsWith("#act")) return;
    const t = setTimeout(() => document.getElementById(window.location.hash.slice(1))?.scrollIntoView({ block: "start" }), 80);
    return () => clearTimeout(t);
  }, [raw]);
  const P = useMemo(() => (input && C ? computePulse(input, C, cs) : null), [input, C, cs]);
  const flow = useMemo(() => (input && P ? flowModel(input, P.acts, cs, web7) : null), [input, P, cs, web7]);
  const lastContact = useMemo(() => {
    const l = [...(cs?.last ?? [])].sort((a, b) => Date.parse(b.at) - Date.parse(a.at))[0];
    if (!l) return null;
    const res = RESULTS.find((r) => r.v === l.result)?.label ?? "연락";
    return { who: l.who, what: `${ACT_LABEL[l.kind as ActKind]?.title ?? ""} 회원 — ${res}`, at: l.at };
  }, [cs]);

  if (err) return <div className="ed-err">{err}</div>;
  if (!raw || !ins) return <div className="ed-empty">불러오는 중</div>;
  if (!raw.latest || !P) return <div className="pf-empty"><b>플랫폼 데이터가 아직 없습니다.</b><p>매일 새벽 4시 수집기가 보내면 연락할 회원이 나타납니다.</p></div>;
  const canAct = raw.me.canConsult;
  const ring = Math.min(1, P.todayContacts / Math.max(1, P.mission));
  const onLogged = (wasBelow: boolean, nowCount: number) => {
    void load();
    if (wasBelow && nowCount >= P.mission) { setParty(Date.now()); show(`오늘 미션 달성! ${P.streak + (P.todayContacts >= P.mission ? 0 : 1)}일 연속`); }
  };

  return (
    <div className="pu ot">
      {flow && <FlowSpine model={flow} active={["signup", "pass", "paid"]} leaks label="연락할 회원이 나오는 곳"
        onNode={(k) => { const el = document.getElementById(`act-${k}`); if (!el) return false; el.scrollIntoView({ behavior: "smooth", block: "start" }); return true; }} />}
      <OpsStrip takenAt={raw.latest.takenAt} collector={raw.latest.source === "collector"} openSessions={raw.latest.extra.quality?.openSessions} last={lastContact} polling />
      <div className="lw-grid">
        <section className="lw w4" aria-label="오늘의 팀 미션">
          <h2>오늘 팀 미션</h2>
          <div className="ot-mis">
            <svg viewBox="0 0 96 96" className={`ot-ring${ring >= 1 ? " done" : ""}`} aria-hidden="true">
              <defs><linearGradient id="ot-rg" x1="0" x2="1" y1="0" y2="1"><stop offset="0" className="g0" /><stop offset="1" className="g1" /></linearGradient></defs>
              <circle cx="48" cy="48" r="38" className="tr" />
              <circle cx="48" cy="48" r="38" className="fl" pathLength={1} style={{ strokeDasharray: `${Math.max(0.001, ring)} 1` }} />
            </svg>
            <div className="lw-big"><Num v={String(P.todayContacts)} /><small> / {P.mission}명</small></div>
          </div>
          <p className="lw-say">{ring >= 1 ? "달성! 내일도 이어 가요." : `${P.mission - P.todayContacts}명 남았어요.`}</p>
          <div className="lw-foot">
            <div className="pu-week" aria-label="최근 7일 미션">
              {P.week.map((w) => <span key={w.d} className={w.hit ? "hit" : w.n ? "part" : ""} title={`${w.d.slice(5)} · ${w.n}건`}><i />{["일", "월", "화", "수", "목", "금", "토"][new Date(`${w.d}T00:00:00Z`).getUTCDay()]}</span>)}
            </div>
            <small>{P.streak}일 연속 · 최고 {P.best}일</small>
          </div>
        </section>

        <section className="lw w8" aria-label="이번 달 팀 목표">
          <h2>이번 달 팀 목표 <small>{P.day}일째 · {P.left}일 남음</small>
            {ins.admin && <button type="button" className="ed-btn sm gh" onClick={() => setGoalOpen(true)}>목표 정하기</button>}</h2>
          {P.goals.length === 0 ? (
            <p className="lw-say">아직 월 목표가 없어요.</p>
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
                    <span className="num">{g.done >= g.goal ? "달성" : f(Math.ceil(g.todayNeed))}</span>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section id="acts" className="lw w12 pu-acts" aria-label="오늘 연락할 회원">
          <h2 title={canAct ? "결과를 누르면 팀 미션에 더해져요" : "보기 전용 계정은 기록할 수 없어요"}>오늘 연락할 회원 <small>{P.acts.length}명{canAct ? "" : " · 보기 전용"}</small></h2>
          {P.acts.length === 0 ? <p className="lw-say">지금은 연락할 회원이 없어요</p> : (
            (Object.keys(ACT_LABEL) as ActKind[]).filter((k) => P.acts.some((a) => a.kind === k)).map((k) => (
              <div key={k} id={`act-${k}`} className="pu-group">
                <h3 title={`${ACT_LABEL[k].why} · ${ACT_LABEL[k].say}`}>{ACT_LABEL[k].title} <small>{P.acts.filter((a) => a.kind === k).length}명</small></h3>
                {P.acts.filter((a) => a.kind === k).map((a) => <ActRow key={`${a.kind}${a.pid}`} a={a} canAct={canAct} before={P.todayContacts} onDone={onLogged} onErr={show}
                         lessons={raw.users.find((u) => u.id === a.pid)?.sAll ?? 0} onSheet={() => setSheet(a.pid)} />)}
              </div>
            ))
          )}
        </section>

        <section className="lw w6" aria-label="배지">
          <h2>배지 <small>팀이 함께 모아요</small></h2>
          <div className="pu-badges">
            {P.badges.map((b) => <div key={b.key} className={b.got ? "got" : ""} title={b.got ? "획득" : b.hint}><i className={`ot-medal${b.got ? " got" : ""}`} aria-hidden="true" /><b>{b.label}</b><small>{b.got ? "획득!" : b.hint}</small></div>)}
          </div>
        </section>
        <section className="lw w6" aria-label="이번 주 연락 기여">
          <h2>이번 주 연락 기여 <small>월요일부터</small></h2>
          {P.weekBoard.length === 0 ? <p className="lw-say">이번 주 첫 연락을 남겨 보세요</p> : (
            <div className="lw-table board">
              <div className="hd"><span>누가</span><span>연락</span></div>
              {P.weekBoard.map((w, i) => <div key={w.who}><span><em className={`ot-rank r${i + 1}`}>{i + 1}</em>{w.who}</span><span className="num">{w.n}건</span></div>)}
            </div>
          )}
        </section>
      </div>
      {party > 0 && <Confetti key={party} />}
      {sheet !== null && (() => { const u = raw.users.find((x) => x.id === sheet); return u ? <UsageSheet user={u} classes={raw.classes} passes={raw.passes} kits={raw.kits} onClose={() => setSheet(null)} onCopied={show} /> : null; })()}
      {goalOpen && <GoalModal settings={ins.settings} onClose={() => setGoalOpen(false)} onSaved={(s) => { setIns({ ...ins, settings: s }); show("목표를 저장했습니다"); }} />}
      {toast}
    </div>
  );
}

function ActRow({ a, canAct, before, onDone, onErr, lessons, onSheet }: { a: Act; canAct: boolean; before: number; onDone: (wasBelow: boolean, now: number) => void; onErr: (t: string) => void; lessons: number; onSheet: () => void }) {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState("");
  const [min, setMin] = useState("");
  const open = async () => {
    try { setEmail((await api<{ email: string }>(`/api/ed/platform/contact/${a.pid}`)).email); }
    catch (e) { onErr(e instanceof Error ? e.message : "연락처를 열지 못했습니다"); }
  };
  const log = async (result: string) => {
    setBusy(true);
    try { await api("/api/ed/platform/contact", { method: "POST", body: { pid: a.pid, kind: a.kind, result, minutes: min === "" ? null : Number(min) } }); setDone(result); onDone(true, before + 1); }
    catch (e) { onErr(e instanceof Error ? e.message : "남기지 못했습니다"); }
    finally { setBusy(false); }
  };
  return (
    <div className={`pu-act${done ? " done" : ""}`}>
      <span className="who"><b>{a.name || "(이름 없음)"}</b><small>{a.sub || "—"}</small></span>
      <span className="due">{a.due}{a.last && <small>마지막 연락 {a.last.who} · {a.last.at.slice(5, 10).replace("-", ".")}</small>}</span>
      <span className="mail">{email ? <a href={`mailto:${email}`}>{email}</a>
        : a.email ? <>{a.email}{canAct && <button type="button" className="ed-btn sm gh" onClick={() => void open()}>연락처 보기</button>}</>
        : <button type="button" className="ed-btn sm gh" title="이름 · 이메일은 업무관리에 남기지 않습니다. 번호를 복사해 플랫폼 관리 화면에서 찾으세요."
            onClick={() => { void navigator.clipboard?.writeText(String(a.pid)).then(() => onErr(`#${a.pid} 복사함 — 플랫폼 관리 화면에서 찾으세요`), () => onErr(`플랫폼 관리 화면에서 #${a.pid} 로 찾으세요`)); }}>#{a.pid} 복사</button>}
        {/* 수업을 한 번이라도 연 회원만 — 학교에 보낼 한 장 */}
        {lessons > 0 && <button type="button" className="ed-btn sm gh us-open" data-l={lessons} onClick={onSheet} title={`수업 ${lessons}회 · 참여 반 · 끝낸 챕터 한 장 — 학교에 보내기`}>사용 요약</button>}</span>
      <span className="res">
        {done ? <em className="cx-chip good">{RESULTS.find((r) => r.v === done)?.label} ✓</em>
          : canAct ? <>
            <MinutePick value={min} onChange={setMin} />
            {RESULTS.map((r) => <button key={r.v} type="button" className="ed-btn sm" disabled={busy} onClick={() => void log(r.v)}>{r.label}</button>)}
          </> : null}
      </span>
    </div>
  );
}

/** 응대에 쓴 분 — 고르지 않아도 된다(원가 · 응대 시간 집계용) */
export function MinutePick({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <select className="ed-input sm min-pick" value={value} onChange={(e) => onChange(e.target.value)} aria-label="걸린 시간(분)" title="응대에 쓴 시간 — 고객 1명에게 드는 사람 시간을 셉니다">
      <option value="">시간</option>
      {[2, 5, 10, 20, 30, 60].map((m) => <option key={m} value={m}>{m}분</option>)}
    </select>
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
