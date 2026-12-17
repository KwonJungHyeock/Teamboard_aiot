"use client";

// 팀원별 현황 (DESIGN.md 5.2 · monitor-v8-home.dc.html) — 제목 → 이번 주 레일 → 팀 표 → LIVE 티커(프레임).
// 2026-12 점검: 등록창 · 「내 업무」 칸은 뺐다(「내 업무」 탭과 겹치고 건수도 달랐다). 업무 맡기기는 팀원 드로어 → 등록 창.
// 업무 숫자는 `/api/tasks`(하위 업무 제외)에서 센다 — 「지남」은 lib/ed/core 의 isOver(보류 · 완료 제외),
// 사람별은 주담당 + 함께하는 사람(isOnTask). 「내 업무」 화면과 같은 기준이다. 팀원 · 목표 미니바는 `/api/ed/control`.
// 계속 움직이는 것은 지남 칸 배지 펄스 하나(팀원 점 breathe 는 모션 표준의 「조용한 팀원」).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { addDays, ago, diffDays, initial, isEnter, isOnTask, isOver as overOf, md, todayKst, wd, type EdTask } from "@/lib/ed/core";
import AddModal, { type AddPreset } from "../AddModal";
import { useMeta, useTasks } from "../data";
import { api, Drawer, useOnChanged, useToast } from "../ui";

interface MonPerson { id: number; name: string; lastSeen: string | null; feed: { message: string; at: string }[] }
interface MonGoal { id: number; level: "year" | "quarter" | "month"; title: string; progress: number; expect: number }
interface MonData { today: string; people: MonPerson[]; goals: MonGoal[]; usage?: Record<number, { days: boolean[]; made: number; done: number; logs: number }> }

const H = 3600e3, D = 24 * H;
const LEVEL = { year: "연간", quarter: "분기", month: "월" } as const;
const iso = (s: string) => s.replace(" ", "T").replace(/\+00$/, "Z");
const DAY: Record<string, string> = { focus: "집중", out: "외근", off: "휴가" };
const strip = (name: string, msg: string) => (msg.startsWith(name) ? msg.slice(name.length).replace(/^이\(가\)\s*/, "") : msg);

export default function Monitor() {
  const router = useRouter();
  const path = usePathname();
  const meta = useMeta();
  const { tasks } = useTasks();
  const [mon, setMon] = useState<MonData | null>(null);
  const [weekOpen, setWeekOpen] = useState(false);
  const [sel, setSel] = useState<number | null>(null);
  const [adding, setAdding] = useState<AddPreset | null>(null);
  const [toast, showToast] = useToast();
  const [flash, setFlash] = useState<Record<number, number>>({});
  const [anim, setAnim] = useState(false);
  // 하루 한 줄 · 상태(0039) — 팀 표에 보이고, 내 행 드로어에서 정한다. Claude 의 set_today 도 같은 값을 쓴다
  const [daily, setDaily] = useState<Record<number, { line: string | null; state: string | null }>>({});
  const [myLine, setMyLine] = useState("");
  const [brief, setBrief] = useState<null | { loading?: boolean; text?: string; range?: string; none?: boolean; err?: string }>(null);
  const loadDaily = useCallback(async () => {
    const r = await fetch("/api/daily", { cache: "no-store" }).catch(() => null);
    if (r?.ok) setDaily((await r.json()).notes ?? {});
  }, []);
  useEffect(() => { void loadDaily(); }, [loadDaily]);
  const saveDay = async (body: { line?: string; state?: string | null }) => {
    const r = await fetch("/api/daily", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    if (r?.ok) void loadDaily();
  };
  const openBrief = async (make = false) => {
    setBrief({ loading: true });
    const r = await fetch("/api/brief" + (make ? "" : "?week=last"), make
      ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ week: "last" }) } : { cache: "no-store" }).catch(() => null);
    const d = r ? await r.json().catch(() => ({})) : {};
    if (!r?.ok) { setBrief({ err: d.error ?? "불러오지 못했습니다" }); return; }
    const range = `${String(d.week?.start ?? "").slice(5).replace("-", ".")} – ${String(d.week?.end ?? "").slice(5).replace("-", ".")}`;
    setBrief(d.brief ? { text: d.brief.text, range } : { none: true, range });
  };
  const lastLive = useRef<number | null>(null);
  const today = todayKst();

  const loadMon = useCallback(async () => { setMon(await api<MonData>("/api/ed/control").catch(() => null)); }, []);
  useEffect(() => { void loadMon(); const t = setTimeout(() => setAnim(true), 150); return () => clearTimeout(t); }, [loadMon]);
  // 고칠 때마다 팀 현황을 바로 다시 받지 않는다 — 몰아서 한 번(업무 목록은 useTasks 가 고친 건만 받는다)
  const monTimer = useRef<ReturnType<typeof setTimeout>>();
  useOnChanged(() => { clearTimeout(monTimer.current); monTimer.current = setTimeout(() => void loadMon(), 1500); });
  useEffect(() => () => clearTimeout(monTimer.current), []);

  // 새 활동 → 그 팀원 행에 하이라이트 한 번 (rowA/rowB 번갈아)
  useEffect(() => {
    const on = (e: Event) => {
      const list = (e as CustomEvent<{ id: number; userId: number | null }[]>).detail ?? [];
      const top = list[0]?.id ?? null;
      const prev = lastLive.current;
      lastLive.current = top;
      if (prev === null || top === null || top === prev) return;
      const fresh = list.filter((x) => x.id > prev && x.userId);
      if (!fresh.length) return;
      setFlash((f) => { const n = { ...f }; for (const x of fresh) n[x.userId!] = (n[x.userId!] ?? 0) + 1; return n; });
      void loadMon();
    };
    window.addEventListener("ed:live", on);
    return () => window.removeEventListener("ed:live", on);
  }, [loadMon]);

  const top = useMemo(() => (tasks ?? []).filter((t) => !t.parentTaskId && t.status !== "dropped" && t.status !== "proposed"), [tasks]);
  const open = useMemo(() => top.filter((t) => t.status !== "done"), [top]);
  const isOver = (t: EdTask) => overOf(t, today);
  const weekEnd = addDays(today, 6);
  const inWeek = (t: EdTask) => t.status !== "done" && !!t.dueDate && t.dueDate >= today && t.dueDate <= weekEnd;

  // ── 이번 주 레일: 지남 + 오늘부터 7일 ──
  const days = Array.from({ length: 7 }, (_, i) => addDays(today, i));
  const overList = open.filter(isOver).sort((a, b) => (a.dueDate! < b.dueDate! ? -1 : 1));
  const dayList = (d: string) => top.filter((t) => t.dueDate === d && t.status !== "done");
  const faces = (ts: EdTask[]) => {
    const seen: string[] = [];
    for (const t of ts) { const n = t.assigneeName ?? "?"; if (!seen.includes(n)) seen.push(n); }
    return seen.slice(0, 4);
  };

  const openTask = (id: number) => router.push(`${path}?task=${id}`, { scroll: false });

  // ── 팀 ──
  const now = Date.now();
  const members = (mon?.people ?? []).map((p) => {
    const ts = open.filter((t) => isOnTask(t, p.id));
    const over = ts.filter(isOver), week = ts.filter(inWeek);
    const ordered = [...over.sort((a, b) => (a.dueDate! < b.dueDate! ? -1 : 1)), ...week.sort((a, b) => (a.dueDate! < b.dueDate! ? -1 : 1)),
      ...ts.filter((t) => !isOver(t) && !inWeek(t))];
    const lastMs = p.lastSeen ? now - Date.parse(iso(p.lastSeen)) : null;
    const fresh = lastMs !== null && lastMs < D, quiet = lastMs !== null && !fresh && lastMs < 14 * D;
    return {
      ...p, ts: ordered, active: ts.length, over: over.length, week: week.length, lastMs, fresh, quiet,
      dim: lastMs === null || lastMs > 60 * D,
      blocks: ts.map((_, i) => (i < over.length ? "var(--red)" : i < over.length + week.length ? "var(--amber)" : "var(--accent)")),
      task: ordered.length ? `${ordered[0].title}${ordered.length > 1 ? ` 외 ${ordered.length - 1}건` : ""}` : "진행 중인 일 없음",
    };
  });
  const selM = members.find((m) => m.id === sel) ?? null;
  const goalColor = (g: MonGoal) => (g.progress >= g.expect ? "var(--green)" : g.progress - g.expect > -10 ? "var(--amber)" : "var(--red)");
  const tone = (n: number, c: string) => (n ? c : "var(--faint)");
  const dueOf = (t: EdTask) => {
    if (isOver(t)) return { meta: `${diffDays(today, t.dueDate!)}일 지남`, color: "var(--red)" };
    if (inWeek(t)) return { meta: t.dueDate === today ? "오늘" : `${wd(t.dueDate!)} ${Number(t.dueDate!.slice(8))}`, color: "var(--amber)" };
    return { meta: t.dueDate ? md(t.dueDate) : "—", color: "var(--accent)" };
  };

  const cell = (key: string, top: string, big: string | number, ts: EdTask[], kind: "over" | "today" | "day") => {
    const fs = faces(ts);
    const empty = ts.length === 0;
    return (
      <div key={key} className="mon-col">
        <button type="button" className={`mon-cell ${kind}${!empty && kind === "day" ? " has" : ""}`} onClick={() => setWeekOpen(!weekOpen)}>
          <div className="mon-cd"><span>{top}</span><b className="tn">{big}</b></div>
          <div className="mon-faces">
            {fs.map((n, i) => <span key={n} className={kind === "over" && i === 0 ? "pulse" : undefined}>{initial(n)}</span>)}
            {empty && <i />}
          </div>
        </button>
        {weekOpen && (
          <div className="mon-tks">
            {(kind === "over" ? ts.slice(0, 6) : ts).map((t) => {
              const done = t.status === "done";
              return (
                <button key={t.id} type="button" className={`mon-tk${done ? " done" : ""}`} onClick={() => openTask(t.id)}>
                  <div className="tt">{t.title}</div>
                  <div className="wh"><span>{initial(t.assigneeName)}</span><em>{t.assigneeName ?? "담당 없음"}</em>
                    {kind === "over" && <b>{diffDays(today, t.dueDate!)}일</b>}</div>
                </button>
              );
            })}
            {kind === "over" && ts.length > 6 && <Link className="mon-more" href="/v3/tasks?f=over">+{ts.length - 6}건 더</Link>}
          </div>
        )}
      </div>
    );
  };

  const shownDays = days.filter((d, i) => i === 0 || dayList(d).length > 0);
  return (
    <>
      <div className="mon-head">
        <h1 className="ed-h1" title="지남 · 이번 주 · 진행 — 주담당과 함께하는 업무를 같이 셉니다">팀원</h1>
        <div className="mon-links">
          <button type="button" className="ed-btn sm" onClick={() => void openBrief()}>주간 브리핑</button>
          {meta && <Link href="/v3/people/me" className="ed-btn sm">내 성과 카드</Link>}
          {meta?.me.lead && <Link href="/v3/people/team" className="ed-btn sm">팀 전체 성과</Link>}
        </div>
      </div>

      <section className="mon-week q q1">
        <button type="button" className="mon-wh" onClick={() => setWeekOpen(!weekOpen)} aria-expanded={weekOpen}>
          <div><b>이번 주</b><span className="tn">{md(today)} – {md(weekEnd)}</span></div>
          <i style={{ transform: `rotate(${weekOpen ? 180 : 0}deg)` }}>▼</i>
        </button>
        <div className="mon-wscroll">
          {/* 2026-12-17 — 업무가 있는 날만(오늘은 늘) */}
          <div className="mon-wgrid" style={{ gridTemplateColumns: `minmax(150px,1.3fr) repeat(${shownDays.length},minmax(108px,1fr))`, minWidth: 150 + 112 * shownDays.length }}>
            {cell("over", "지남", overList.length, overList, "over")}
            {shownDays.map((d) => cell(d, d === today ? `${wd(d)} · 오늘` : wd(d), Number(d.slice(8)), dayList(d), d === today ? "today" : "day"))}
          </div>
        </div>
      </section>

      <div className="mon-grid">
        <section className="mon-team q q3">
          <div className="mon-sh team">
            <h2>팀</h2>
            <div className="mon-goals">
              {(mon?.goals ?? []).map((g) => (
                <div key={g.id} title={g.title} className="mon-g">{LEVEL[g.level]}
                  <div className="bar"><i style={{ width: anim ? `${g.progress}%` : "0%", background: goalColor(g) }} /><em style={{ left: `${g.expect}%` }} /></div>
                  <span className="tn" style={{ color: goalColor(g) }}>{g.progress}%</span>
                </div>
              ))}
            </div>
          </div>
          <div className={`mon-table${mon?.usage ? " u" : ""}`}>
            <div className="mon-th"><span>팀원</span><span>진행 업무</span>{mon?.usage && <span className="uh" title="그날 업무 등록 · 완료 · 업무일지 · 하루 한 줄 등 무엇이든 남긴 날. 팀장만 봅니다">최근 7일</span>}<div className="n3"><span className="a">진행</span><span className="w">이번 주</span><span className="o">지남</span></div></div>
            {members.map((m) => (
              <div key={m.id} className="mon-tr" role="button" tabIndex={0} onClick={() => setSel(m.id)} onKeyDown={(e) => { if (e.key === "Enter") setSel(m.id); }}
                   style={{ opacity: m.dim ? 0.5 : 1, animation: flash[m.id] ? `${flash[m.id] % 2 ? "rowA" : "rowB"} 1.4s ease-out backwards` : undefined }}>
                <div className="who">
                  <span className="av">{initial(m.name)}<i className={m.fresh ? "fresh" : m.quiet ? "quiet" : ""} /></span>
                  <div><b>{m.name}</b><small style={{ color: daily[m.id]?.state ? "var(--accent)" : m.fresh ? "var(--green)" : "var(--faint)" }}>{daily[m.id]?.state ? `${DAY[daily[m.id].state!] ?? ""}${daily[m.id].line ? ` · ${daily[m.id].line}` : ""}` : daily[m.id]?.line ? daily[m.id].line : m.lastMs === null ? "기록 없음" : ago(iso(m.lastSeen!))}</small></div>
                </div>
                <div className="wk">
                  <div className="blk">{m.blocks.map((c, i) => <span key={i} style={{ background: c }} />)}</div>
                  <div className="ln">{m.task}</div>
                </div>
                {mon?.usage && (() => {
                  const u = mon.usage[m.id] ?? { days: Array(7).fill(false), made: 0, done: 0, logs: 0 };
                  const n = u.days.filter(Boolean).length;
                  return (
                    <div className="use" title={`최근 7일 중 ${n}일 · 등록 ${u.made} · 완료 ${u.done} · 일지 ${u.logs}`} aria-label={`최근 7일 중 ${n}일 사용`}>
                      {u.days.map((on, i) => <i key={i} className={on ? "on" : undefined} />)}<b className="tn">{n}</b>
                    </div>
                  );
                })()}
                <div className="n3 num tn">
                  <span style={{ color: tone(m.active, "var(--accent)") }}>{m.active}</span>
                  <span style={{ color: tone(m.week, "var(--amber)") }}>{m.week}</span>
                  <span style={{ color: tone(m.over, "var(--red)") }}>{m.over}</span>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>

      {selM && (
        <Drawer onClose={() => setSel(null)} width={420} label={selM.name}>
          <div className="mon-dh">
            <span className="av">{initial(selM.name)}<i style={{ background: selM.fresh ? "var(--green)" : selM.quiet ? "var(--amber)" : "var(--faint)" }} /></span>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div className="nm">{selM.name}</div>
              <div className="ls" style={{ color: selM.fresh ? "var(--green)" : "var(--faint)" }}>{selM.lastMs === null ? "기록 없음" : ago(iso(selM.lastSeen!))}</div>
            </div>
            <button type="button" className="ed-x" onClick={() => setSel(null)} aria-label="닫기">✕</button>
          </div>
          <div className="mon-d3">
            <div><b className="tn" style={{ color: tone(selM.active, "var(--accent)") }}>{selM.active}</b><span style={{ color: "var(--accent)" }}>진행</span></div>
            <div><b className="tn" style={{ color: tone(selM.week, "var(--amber)") }}>{selM.week}</b><span style={{ color: "var(--amber)" }}>이번 주</span></div>
            <div><b className="tn" style={{ color: tone(selM.over, "var(--red)") }}>{selM.over}</b><span style={{ color: "var(--red)" }}>지남</span></div>
          </div>
          {meta && (
            <div className="mon-go">
              {(meta.me.lead || selM.id === meta.me.id) && <>
                <Link href={`/v3/people/${selM.id}`} className="ed-btn sm pri">성과 카드</Link>
                <Link href={selM.id === meta.me.id ? "/v3/log" : `/v3/log?owner=${selM.id}`} className="ed-btn sm">업무일지</Link>
              </>}
              {selM.id !== meta.me.id && <Link href={`/v3/requests?to=${selM.id}`} className="ed-btn sm">업무 요청</Link>}
            </div>
          )}
          <div className="db mon-db">
            {(selM.id === meta?.me.id || daily[selM.id]?.line || daily[selM.id]?.state) && (
              <div className="grp">
                <div className="lb">오늘</div>
                {selM.id === meta?.me.id ? (
                  <>
                    <input className="ed-input" placeholder="오늘 할 일 한 줄 · Enter" defaultValue={daily[selM.id]?.line ?? ""} key={daily[selM.id]?.line ?? ""}
                           onChange={(e) => setMyLine(e.target.value)}
                           onKeyDown={(e) => { if (isEnter(e)) { e.preventDefault(); void saveDay({ line: myLine }); } }}
                           onBlur={() => { if (myLine !== (daily[selM.id]?.line ?? "")) void saveDay({ line: myLine }); }} />
                    <div className="ed-chips">
                      {[["", "보통"], ["focus", "집중"], ["out", "외근"], ["off", "휴가"]].map(([k, l]) => (
                        <button key={k} type="button" className={`ed-chip${(daily[selM.id]?.state ?? "") === k ? " on" : ""}`} onClick={() => void saveDay({ state: k || null })}>{l}</button>
                      ))}
                    </div>
                  </>
                ) : (
                  <div className="mon-day">{daily[selM.id]?.state && <b>{DAY[daily[selM.id].state!]}</b>}{daily[selM.id]?.line}</div>
                )}
              </div>
            )}
            <div className="grp">
              <div className="lb">업무</div>
              {selM.ts.slice(0, 8).map((t) => {
                const x = dueOf(t);
                return (
                  <button key={t.id} type="button" className="mon-dt" onClick={() => { setSel(null); openTask(t.id); }}>
                    <i style={{ background: x.color }} /><span>{t.title}</span><em style={{ color: x.color }}>{x.meta}</em>
                  </button>
                );
              })}
              {selM.ts.length > 8 && <Link className="mon-rest" href={`/v3/tasks?who=${selM.id}`}>+{selM.ts.length - 8}건 · 업무 목록에서 보기</Link>}
              {selM.ts.length === 0 && <div className="ed-empty">진행 중인 일 없음</div>}
            </div>
            <div className="grp" style={{ gap: 2 }}>
              <div className="lb" style={{ paddingBottom: 6 }}>최근 활동</div>
              {selM.feed.map((f, i) => (
                <div key={i} className="mon-fd"><span>{strip(selM.name, f.message)}</span><em>{ago(iso(f.at))}</em></div>
              ))}
              {selM.feed.length === 0 && <div className="ed-empty">기록 없음</div>}
            </div>
          </div>
          <div className="df">
            <button type="button" className="ed-btn pri lg" style={{ flex: 1 }} onClick={() => { setAdding({ kind: "task", who: selM.id, send: selM.id === meta?.me.id ? undefined : "assign" }); setSel(null); }}>업무 맡기기</button>
            <Link className="ed-btn lg" style={{ flex: 1, color: "var(--ink)" }} href={`/v3/tasks?who=${selM.id}`}>전체 업무</Link>
          </div>
        </Drawer>
      )}
      {brief && (
        <Drawer onClose={() => setBrief(null)} width={460} label="주간 브리핑">
          <div className="dh" style={{ alignItems: "center" }}>
            <div style={{ flex: 1 }}><div style={{ fontSize: 20, fontWeight: 700 }}>주간 브리핑</div>{brief.range && <div className="ed-crumb tn" style={{ marginTop: 2 }}>지난주 · {brief.range}</div>}</div>
            <button type="button" className="ed-x" onClick={() => setBrief(null)} aria-label="닫기">✕</button>
          </div>
          <div className="db">
            {brief.loading ? <div className="ed-empty">불러오는 중</div>
              : brief.err ? <div className="ed-err">{brief.err}</div>
              : brief.none ? <div className="ed-empty">아직 없음</div>
              : <div className="mon-brief-t">{brief.text}</div>}
          </div>
          {!brief.loading && (brief.none || brief.text) && (
            <div className="df"><button type="button" className="ed-btn pri lg" style={{ flex: 1 }} onClick={() => void openBrief(true)}>{brief.none ? "브리핑 만들기" : "다시 만들기"}</button></div>
          )}
        </Drawer>
      )}
      {adding && <AddModal preset={adding} onClose={() => setAdding(null)}
                           onDone={(msg, id) => showToast(msg, id ? { label: "열기", run: () => openTask(id) } : undefined)} />}
      {toast}
    </>
  );
}
