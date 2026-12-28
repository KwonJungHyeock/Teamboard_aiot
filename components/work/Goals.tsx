"use client";

// 목표 — 연간 → 분기 → 월 트리 + 오른쪽 상세 (DESIGN.md 5.7 · goals.dc.html).
//   기대치 = 오늘이 목표 기간 안에서 차지하는 위치(%). 진척 = 서버가 저장한 값(연결 업무 완료율).
//   상태: 100% 달성 · 진척−기대치 ≥ 0 앞서감 · −10%p 이내 조금 늦음 · 그보다 늦으면 뒤처짐 · 진척 없음 계획
//         · 기간이 끝났는데 진척이 없으면 「진척 없음(기간 종료)」.
//   상세: 고치기(이름 · 기간 · 담당 · 상위) · 보관(되돌리기) · 업무 줄마다 「연결 해제」. 「보관함」 탭에서 되살린다(2026-12).
//   만들기: 팀장은 팀 · 개인을 고르고, 팀원은 처음부터 「개인 목표」. 기간은 이번 · 다음(해 · 분기 · 달)에서 고른다.
//   연결된 업무는 그 목표와 하위 목표에 걸린 업무 전부(`/api/tasks` 의 goalIds).
//   수치 목표(KPI): 목표값 · 단위를 두면 진척은 「현재값 ÷ 목표값」이다(서버 recomputeGoal). 현재값은 담당자가 갱신한다.
import { useCallback, useEffect, useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { diffDays, isEnter, lookOf, todayKst, wd, type EdTask, type Look } from "@/lib/core/rules";
import { createTask, patchTask, pickPeople, useMeta, useTasks, type Meta } from "@/components/common/data";
import { api, Drawer, Seg, useOnChanged, usePop, useToast } from "@/components/common/ui";

interface GNode {
  id: number; parentId: number | null; periodType: "year" | "quarter" | "month"; periodStart: string; periodEnd: string;
  title: string; progress: number | null; ownerName: string | null; ownerActorId?: number | null; scope: string; children: GNode[];
  /** 수치 목표(KPI, 2026-11) — 목표값이 있고 현재값을 적으면 달성률 = 현재 ÷ 목표 */
  targetMetric?: string | null; targetValue?: number | null; currentValue?: number | null;
  /** 기간이 끝난 목표의 마감 기록 — 끝난 날의 진척(그 뒤에 업무를 끝내도 안 바뀐다) */
  closing?: { ended: boolean; progress: number | null; date: string | null };
}
/** 보여 줄 진척 — 끝난 목표는 마감값(2026-12-28: 해가 바뀐 뒤 지난 해 달성률이 움직이지 않게), 진행 중이면 지금 값 */
const pctOf = (g: GNode) => (g.closing?.ended && g.closing.progress != null ? g.closing.progress : g.progress);
interface Row { g: GNode; depth: number; group: string; pct: number | null; expect: number | null; ended: boolean }
interface Archived { id: number; title: string; period_type: GNode["periodType"]; period_start: string; scope: string; owner_name: string | null; parent_title: string | null }
type Period = GNode["periodType"];

const SCOPE = { year: "연간", quarter: "분기", month: "월" } as const;
const ST_COLOR: Record<"done" | "doing" | "over" | "todo", string> = { done: "var(--green)", doing: "var(--accent)", over: "var(--red)", todo: "var(--faint)" };
const ST_LABEL: Record<"done" | "doing" | "over" | "todo", string> = { done: "완료", doing: "진행", over: "지남", todo: "시작 전" };

function expectOf(g: GNode, today: string): number | null {
  if (today < g.periodStart) return 0;
  if (today > g.periodEnd) return 100;
  const all = diffDays(g.periodEnd, g.periodStart) + 1;
  return Math.round(((diffDays(today, g.periodStart) + 1) / all) * 100);
}
function stateOf(pct: number | null, expect: number | null, ended = false): { label: string; long: string; color: string } {
  if (pct == null) return ended ? { label: "진척 없음", long: "진척 없음(기간 종료)", color: "var(--red)" } : { label: "계획", long: "아직 시작 전", color: "var(--faint)" };
  if (pct >= 100) return { label: "달성", long: "달성", color: "var(--green)" };
  const d = pct - (expect ?? 0);
  if (d >= 0) return { label: "앞서감", long: `기대보다 ${d}%p 앞섬`, color: "var(--green)" };
  if (d > -10) return { label: "조금 늦음", long: `기대보다 ${-d}%p 늦음`, color: "var(--amber)" };
  return { label: "뒤처짐", long: `기대보다 ${-d}%p 늦음`, color: "var(--red)" };
}
function periodLabel(g: { periodType: Period; periodStart: string }, withYear = false): string {
  const y = g.periodStart.slice(0, 4), m = Number(g.periodStart.slice(5, 7));
  if (g.periodType === "year") return withYear ? `${y}년` : y;
  if (g.periodType === "quarter") return `${y} Q${Math.floor((m - 1) / 3) + 1}`;
  return withYear ? `${y}년 ${m}월` : `${m}월`;
}
/** 그 주기의 시작일 — 오늘이 든 기간에서 n칸 옮긴 것 */
function periodStartOf(type: Period, today: string, n: number): string {
  const y = Number(today.slice(0, 4)), m = Number(today.slice(5, 7));
  if (type === "year") return `${y + n}-01-01`;
  const step = type === "quarter" ? 3 : 1;
  const m0 = type === "quarter" ? Math.floor((m - 1) / 3) * 3 : m - 1;
  const d = new Date(Date.UTC(y, m0 + n * step, 1));
  return d.toISOString().slice(0, 10);
}
const periodEndOf = (type: Period, start: string) => {
  const y = Number(start.slice(0, 4)), m = Number(start.slice(5, 7));
  const span = type === "year" ? 12 : type === "quarter" ? 3 : 1;
  return new Date(Date.UTC(y, m - 1 + span, 0)).toISOString().slice(0, 10);
};
const PARENT_OF: Record<Period, Period | null> = { year: null, quarter: "year", month: "quarter" };
/** 고칠 수 있는가 — 팀 목표는 팀장, 개인 목표는 본인(서버와 같은 규칙) */
const canEditGoal = (m: Meta | null, g: { scope: string; ownerActorId?: number | null }) => !!m && (g.scope === "personal" ? g.ownerActorId === m.me.id : !!m.me.lead);
function dueTxt(t: EdTask, look: Look, today: string): string {
  if (look === "done") return "완료";
  if (!t.dueDate) return "";
  const n = diffDays(t.dueDate, today);
  if (n < 0) return `${-n}일 지남`;
  if (n === 0) return "오늘";
  return `${Number(t.dueDate.slice(8, 10))}일(${wd(t.dueDate)})`;
}

export default function Goals() {
  const router = useRouter();
  const path = usePathname();
  const sp = useSearchParams();
  const today = todayKst();
  const { tasks } = useTasks();
  const [tree, setTree] = useState<GNode[] | null>(null);
  const [err, setErr] = useState("");
  const meta = useMeta();
  const [filter, setFilter] = useState<"all" | "doing" | "done" | "archive">("all");
  const [sel, setSel] = useState<number | null>(() => Number(sp.get("g")) || null);
  const [flip, setFlip] = useState(0);
  const [mounted, setMounted] = useState(false);
  const [toast, showToast] = useToast();

  const load = useCallback(async () => {
    try { setTree((await api<{ tree: GNode[] }>("/api/goals")).tree); }
    catch (e) { setErr(e instanceof Error ? e.message : "불러오지 못했습니다"); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  useOnChanged(() => { void load(); });
  useEffect(() => { const t = setTimeout(() => setMounted(true), 80); return () => clearTimeout(t); }, []);

  // 트리 → 줄(깊이 우선, 기간 순). 연도 묶음: 시작 전인 해는 「n 계획」
  const all = useMemo<Row[]>(() => {
    const out: Row[] = [];
    const walk = (g: GNode, depth: number, group: string) => {
      out.push({ g, depth, group, pct: pctOf(g), expect: expectOf(g, today), ended: today > g.periodEnd });
      [...g.children].sort((a, b) => a.periodStart.localeCompare(b.periodStart) || a.id - b.id).forEach((c) => walk(c, depth + 1, group));
    };
    [...(tree ?? [])].sort((a, b) => a.periodStart.localeCompare(b.periodStart) || a.id - b.id).forEach((g) => {
      const y = g.periodStart.slice(0, 4);
      walk(g, 0, g.periodStart > today ? `${y} 계획` : y);
    });
    return out;
  }, [tree, today]);
  const rows = all.filter((r) => filter === "all" || filter === "archive" || (filter === "doing" ? r.pct != null && r.pct < 100 : r.pct != null && r.pct >= 100));
  const byId = useMemo(() => new Map(all.map((r) => [r.g.id, r])), [all]);

  // 기간 타임라인(2026-12-21 시안 3) — 가로축 = 그 해 1~12월. 목표는 자기 기간 자리에 막대, 채움 = 진척, 세로선 = 오늘.
  //   누르면 오른쪽 창(자세히). 해 옮기기 ‹ › — 처음엔 올해
  const [year, setYear] = useState(() => Number(today.slice(0, 4)));
  const years = useMemo(() => { const ys = new Set<number>([Number(today.slice(0, 4))]); for (const r of all) { ys.add(Number(r.g.periodStart.slice(0, 4))); ys.add(Number(r.g.periodEnd.slice(0, 4))); } return Array.from(ys).sort(); }, [all, today]);
  const y0 = `${year}-01-01`, y1 = `${year}-12-31`, yDays = diffDays(y1, y0) + 1;
  const pos = (d: string) => Math.max(0, Math.min(100, (diffDays(d < y0 ? y0 : d > y1 ? y1 : d, y0) / yDays) * 100));
  const inYear = rows.filter((r) => r.g.periodStart <= y1 && r.g.periodEnd >= y0);
  const months = Array.from({ length: 12 }, (_, i) => diffDays(`${year}-${String(i + 1).padStart(2, "0")}-01`, y0) / yDays);
  const todayX = today >= y0 && today <= y1 ? ((diffDays(today, y0) + 0.5) / yDays) * 100 : null;
  const pick = (id: number) => {
    setSel(id); setFlip((n) => n + 1);
    const r = byId.get(id); if (r) { const y = Number(r.g.periodStart.slice(0, 4)); if (r.g.periodEnd.slice(0, 4) < String(year) || y > year) setYear(y); }
    const q = new URLSearchParams(sp.toString()); q.set("g", String(id));
    router.replace(`${path}?${q}`, { scroll: false });
  };
  const close = () => { setSel(null); const q = new URLSearchParams(sp.toString()); q.delete("g"); router.replace(q.toString() ? `${path}?${q}` : path, { scroll: false }); };

  const cur = sel != null ? byId.get(sel) : undefined;

  return (
    <div className="gol">
      <div className="gol-head">
        <div className="l">
          <h1 className="ed-h1">목표</h1>
          {filter !== "archive" && years.length > 0 && (
            <div className="gol-yr" aria-label="해 옮기기">
              <button type="button" onClick={() => setYear(year - 1)} disabled={year <= years[0]} aria-label="지난해">‹</button>
              <b className="tn">{year}</b>
              <button type="button" onClick={() => setYear(year + 1)} disabled={year >= years[years.length - 1]} aria-label="다음 해">›</button>
            </div>
          )}
          <Seg value={filter} onChange={setFilter} className="gol-seg"
               options={[{ v: "all", label: "전체" }, { v: "doing", label: "진행 중" }, { v: "done", label: "달성" }, { v: "archive", label: "보관함" }]} />
        </div>
        <div className="r">
          <NewGoal meta={meta} selected={cur?.g ?? null} onMade={(id, personal) => { void load().then(() => pick(id)); showToast(personal ? "개인 목표를 만들었습니다 · 나와 팀장만 봅니다" : "팀 목표를 만들었습니다"); }} onErr={showToast} />
        </div>
      </div>
      {filter !== "archive" && tree && rows.length === 0 ? <div className="ed-empty gol-none">{err || "목표 없음"}</div>
        : filter === "archive" ? <GoalArchive meta={meta} toast={showToast} onRestored={(id) => { setFilter("all"); void load().then(() => pick(id)); }} /> : (<>
      <section className="gol-tl">
        <div className="gol-tlh">
          <span className="lb">{year}년 목표 <b className="tn">{inYear.length}</b></span>
          {months.map((m, i) => <span key={i} className={`mo${todayX != null && Number(today.slice(5, 7)) === i + 1 ? " now" : ""}`} style={{ ["--x" as string]: m } as React.CSSProperties}>{i + 1}월</span>)}
        </div>
        <div className="gol-tlb ed-scroll" data-user-text><div className="in">
          {months.map((m, i) => <i key={i} className="gol-ml" style={{ ["--x" as string]: m } as React.CSSProperties} />)}
          {err && <div className="ed-err" style={{ padding: 12 }}>{err}</div>}
          {tree && inYear.length === 0 && <div className="ed-empty" style={{ padding: "18px 16px" }}>{year}년 목표 없음</div>}
          {inYear.map((r, i) => {
            const st = stateOf(r.pct, r.expect, r.ended);
            const L = pos(r.g.periodStart), R = pos(r.g.periodEnd);
            const W = Math.max(R - L + 100 / yDays, 1.2);
            const cut = r.g.periodStart < y0 || r.g.periodEnd > y1;
            const gap = r.pct != null && r.pct < 100 ? r.pct - (r.expect ?? 0) : null;
            return (
              <div key={r.g.id} role="button" tabIndex={0} className={`gol-tr d${Math.min(r.depth, 2)}${r.g.id === sel ? " on" : ""}${r.pct == null ? " plan" : ""}`}
                   style={{ animationDelay: `${(0.05 + Math.min(i, 14) * 0.035).toFixed(2)}s` }}
                   onClick={() => pick(r.g.id)} onKeyDown={(e) => { if (e.key === "Enter") pick(r.g.id); }}>
                <div className="nm" style={{ paddingLeft: 22 + r.depth * 18 }}>
                  <span className="sc">{SCOPE[r.g.periodType]}</span>
                  <div><b>{r.g.title}</b><small>{periodLabel(r.g)}{r.g.ownerName ? ` · ${r.g.ownerName}` : ""}</small></div>
                </div>
                <div className="tk">
                  <div className={`bar${cut ? " cut" : ""}`} style={{ left: `${L}%`, width: `${W}%` }} title={`${st.long}${r.expect != null && r.pct != null && r.pct < 100 ? ` · 오늘 기대치 ${r.expect}%` : ""}`}>
                    <i style={{ width: mounted && r.pct != null ? `${Math.min(r.pct, 100)}%` : "0%", background: st.color }} />
                  </div>
                  <span className="pc tn" style={{ left: `calc(${Math.min(L + W, 100)}% + 8px)`, color: r.pct == null ? "var(--faint)" : st.color }}>
                    {r.pct == null ? "계획" : `${r.pct}%`}{gap != null && gap < 0 && <em> {gap}%p</em>}
                  </span>
                </div>
              </div>
            );
          })}
          {todayX != null && inYear.length > 0 && <div className="gol-now" style={{ ["--x" as string]: todayX / 100 } as React.CSSProperties}><span>오늘</span></div>}
        </div></div>
      </section>
      {cur && (
        <Drawer onClose={close} width={460} label={cur.g.title}>
          <Detail key={cur.g.id} row={cur} byId={byId} all={all} meta={meta} tasks={tasks} today={today} flip={flip} mounted={mounted} onPick={pick} toast={showToast}
                  reload={load} onClose={close} />
        </Drawer>
      )}
      </>)}
      {toast}
    </div>
  );
}

function Detail({ row, byId, all, meta, tasks, today, flip, mounted, onPick, toast, reload, onClose }: {
  onClose?: () => void;
  row: Row; byId: Map<number, Row>; all: Row[]; meta: Meta | null; tasks: EdTask[] | null; today: string; flip: number; mounted: boolean; onPick: (id: number) => void;
  toast: (t: string, action?: { label: string; run: () => void }) => void; reload: () => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const canEdit = canEditGoal(meta, row.g);
  const router = useRouter();
  const path = usePathname();
  const sp = useSearchParams();
  const g = row.g;
  const st = stateOf(row.pct, row.expect, row.ended);
  const par = g.parentId != null ? byId.get(g.parentId)?.g : undefined;
  const sub = useMemo(() => { const s = new Set<number>(); const w = (n: GNode) => { s.add(n.id); n.children.forEach(w); }; w(g); return s; }, [g]);
  const linked = useMemo(() => (tasks ?? []).filter((t) => t.goalIds.some((id) => sub.has(id)) && ["todo", "doing", "review", "done"].includes(t.status))
    .map((t) => { const l = lookOf(t, today); return { t, look: l, k: (l === "review" ? "doing" : l) as "done" | "doing" | "over" | "todo" }; }), [tasks, sub, today]);
  const order = ["over", "doing", "todo", "done"];
  const sorted = [...linked].sort((a, b) => order.indexOf(a.k) - order.indexOf(b.k) || (a.t.dueDate ?? "9999").localeCompare(b.t.dueDate ?? "9999"));
  const cnt = (k: string) => linked.filter((x) => x.k === k).length;
  const segs = (["done", "doing", "over", "todo"] as const).map((k) => ({ k, n: cnt(k) })).filter((x) => x.n);
  const open = (id: number) => { const q = new URLSearchParams(sp.toString()); q.set("task", String(id)); router.push(`${path}?${q}`, { scroll: false }); };
  /** 보관 — 물어보고, 5초 동안 되돌리기 */
  const archive = async () => {
    if (!window.confirm(`「${g.title}」 목표를 보관할까요?\n연결된 업무는 그대로 남고, 「보관함」에서 되살릴 수 있습니다.`)) return;
    try {
      await api(`/api/goals/${g.id}`, { method: "PUT", body: { isActive: false } });
      window.dispatchEvent(new Event("ed:changed"));
      await reload();
      toast("목표를 보관했습니다", { label: "되돌리기", run: () => void api(`/api/goals/${g.id}`, { method: "PUT", body: { isActive: true } })
        .then(() => { window.dispatchEvent(new Event("ed:changed")); return reload(); }).then(() => onPick(g.id))
        .catch((e) => toast(e instanceof Error ? e.message : "되살리지 못했습니다")) });
    } catch (e) { toast(e instanceof Error ? e.message : "보관하지 못했습니다"); }
  };
  /** 업무 연결 해제 — 이 목표에 직접 걸린 업무만(하위 목표에 걸린 것은 그 목표에서) */
  const unlink = async (t: EdTask) => {
    try {
      await patchTask(t.id, { goalIds: t.goalIds.filter((x) => x !== g.id) });
      toast("업무 연결을 풀었습니다", { label: "되돌리기", run: () => void patchTask(t.id, { goalIds: Array.from(new Set([...t.goalIds, g.id])) }).catch(() => toast("다시 잇지 못했습니다")) });
    } catch (e) { toast(e instanceof Error ? e.message : "연결을 풀지 못했습니다"); }
  };

  return (
    <aside className="gol-det">
      <div className={`in ed-scroll det${flip % 2 ? "A" : "B"}`}>
        <div className="hd">
          <div className="mt">
            <span className="sc" style={{ color: g.periodType === "year" ? "var(--ink)" : g.periodType === "quarter" ? "var(--accent)" : "var(--sub)" }}>{SCOPE[g.periodType]}</span>
            {periodLabel(g)}{g.ownerName && <span>· 담당 {g.ownerName}</span>}
          </div>
          <div className="tt">{g.title}</div>
          {onClose && <button type="button" className="ed-x gol-x" onClick={onClose} aria-label="닫기">✕</button>}
          {par && <button type="button" className="up" onClick={() => onPick(par.id)}>↑ {par.title}</button>}
          {canEdit && !editing && (
            <div className="acts">
              <button type="button" className="ed-btn sm" onClick={() => setEditing(true)}>고치기</button>
              <button type="button" className="ed-btn sm gh" onClick={() => void archive()}>보관</button>
            </div>
          )}
        </div>
        {editing && <EditGoal g={g} all={all} meta={meta} today={today} toast={toast} done={async (saved) => { setEditing(false); if (saved) { window.dispatchEvent(new Event("ed:changed")); await reload(); } }} />}
        <div className="pg">
          <div className="big"><span className="tn" style={{ color: st.color }}>{row.pct == null ? "—" : `${row.pct}%`}</span><em style={{ color: st.color }}>{st.long}</em></div>
          <div className="sbar">
            {segs.map((s) => <span key={s.k} style={{ flexGrow: mounted ? s.n : 0, background: ST_COLOR[s.k] }} />)}
            {row.expect != null && row.pct != null && row.pct < 100 && <i style={{ left: `${row.expect}%` }} />}
          </div>
          {segs.length > 0 && <div className="lg">{segs.map((s) => <span key={s.k}><i style={{ background: ST_COLOR[s.k] }} />{ST_LABEL[s.k]}<b className="tn">{s.n}</b></span>)}</div>}
        </div>
        <Kpi g={g} toast={toast} />
        {g.children.length > 0 && (
          <div className="kids">
            <span className="ed-label">하위 목표</span>
            {[...g.children].sort((a, b) => a.periodStart.localeCompare(b.periodStart)).map((c) => {
              const r = byId.get(c.id); const cp = pctOf(c); const s = stateOf(cp, r?.expect ?? null, r?.ended);
              return (
                <button key={c.id} type="button" onClick={() => onPick(c.id)}>
                  <span className="t">{c.title}</span>
                  <span className="b"><span style={{ width: `${cp ?? 0}%`, background: s.color }} /></span>
                  <span className="p tn">{cp == null ? "—" : `${cp}%`}</span>
                </button>
              );
            })}
          </div>
        )}
        <div className="tasks">
          <div className="th"><span className="ed-label">연결된 업무 {linked.length}</span><LinkTask goalId={g.id} tasks={tasks} linkedIds={new Set(linked.map((x) => x.t.id))} toast={toast} /></div>
          {sorted.map(({ t, look, k }, i) => (
            <div key={t.id} role="button" tabIndex={0} className="tk" style={{ animationDelay: `${(0.1 + Math.min(i, 14) * 0.03).toFixed(2)}s` }}
                 onClick={() => open(t.id)} onKeyDown={(e) => { if (e.key === "Enter") open(t.id); }}>
              <i style={{ background: ST_COLOR[k] }} />
              <span className={`t${k === "done" ? " done" : ""}`}>{t.title}</span>
              <span className="w">{t.assigneeName ?? ""}</span>
              <span className="d tn" style={{ color: k === "over" ? "var(--red)" : "var(--faint)" }}>{dueTxt(t, look, today)}</span>
              {t.goalIds.includes(g.id)
                ? <button type="button" className="ul" title="이 목표와 연결 풀기" onClick={(ev) => { ev.stopPropagation(); void unlink(t); }}>연결 해제</button>
                : <span className="ul sub" title="하위 목표에 걸린 업무입니다">하위</span>}
            </div>
          ))}
          {tasks && linked.length === 0 && <div className="ed-empty" style={{ padding: "14px 6px" }}>연결된 업무 없음</div>}
          {meta && <AddToGoal goalId={g.id} me={meta.me.id} toast={toast} onOpen={open} />}
        </div>
      </div>
    </aside>
  );
}

/** 이 목표에 새 업무 — 한 줄 쓰고 Enter. 담당은 나, 기한 없음, 이 목표에 걸린다(2026-12-21) */
function AddToGoal({ goalId, me, toast, onOpen }: { goalId: number; me: number; toast: (t: string, action?: { label: string; run: () => void }) => void; onOpen: (id: number) => void }) {
  const [v, setV] = useState("");
  const [busy, setBusy] = useState(false);
  const add = async () => {
    const title = v.trim(); if (!title || busy) return;
    setBusy(true);
    try { const { id } = await createTask({ title, assigneeId: me, status: "todo", dueDate: null, goalIds: [goalId] }); setV(""); toast("이 목표에 업무를 만들었습니다", id ? { label: "열기", run: () => onOpen(id) } : undefined); }
    catch (e) { toast(e instanceof Error ? e.message : "만들지 못했습니다"); }
    finally { setBusy(false); }
  };
  return (
    <div className="gol-add">
      <span aria-hidden>＋</span>
      <input value={v} onChange={(e) => setV(e.target.value)} placeholder="이 목표에 업무 추가 · Enter" aria-label="이 목표에 업무 추가" maxLength={200}
             onKeyDown={(e) => { if (isEnter(e)) { e.preventDefault(); void add(); } }} disabled={busy} />
    </div>
  );
}

/** + 업무 연결 — 아직 이 목표에 안 걸린 업무(상위 업무만)를 골라 goalIds 에 더한다 */
function LinkTask({ goalId, tasks, linkedIds, toast }: { goalId: number; tasks: EdTask[] | null; linkedIds: Set<number>; toast: (t: string) => void }) {
  const [open, setOpen, ref] = usePop<"link">();
  const [q, setQ] = useState("");
  const cands = (tasks ?? []).filter((t) => t.parentTaskId === null && !linkedIds.has(t.id) && ["todo", "doing", "review"].includes(t.status)
    && (!q.trim() || t.title.toLowerCase().includes(q.trim().toLowerCase()))).slice(0, 40);
  const link = async (t: EdTask) => {
    setOpen(null); setQ("");
    try { await patchTask(t.id, { goalIds: Array.from(new Set([...t.goalIds, goalId])) }); toast("업무를 연결했습니다"); }
    catch (e) { toast(e instanceof Error ? e.message : "연결하지 못했습니다"); }
  };
  return (
    <div className="ed-rel" ref={ref}>
      <button type="button" className="gol-link" onClick={() => setOpen(open ? null : "link")}>+ 업무 연결</button>
      {open && (
        <div className="ed-pop gol-linkpop">
          <input className="ed-input" placeholder="업무 찾기" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
          {cands.length === 0 ? <div className="ed-empty" style={{ padding: "8px 10px" }}>없음</div>
            : cands.map((t) => <button key={t.id} type="button" onClick={() => void link(t)}><span className="t">{t.title}</span><em>{t.assigneeName ?? ""}</em></button>)}
        </div>
      )}
    </div>
  );
}

/** + 목표 — 제목 + 주기 + 기간(이번 · 다음). 팀장은 팀 · 개인을 고르고, 팀원은 개인 목표. 고른 목표가 바로 위 단계이고 기간이 맞으면 그 아래에 만든다 */
function NewGoal({ meta, selected, onMade, onErr }: { meta: Meta | null; selected: GNode | null; onMade: (id: number, personal: boolean) => void; onErr: (t: string) => void }) {
  const [open, setOpen, ref] = usePop<"new">();
  const [title, setTitle] = useState("");
  const [type, setType] = useState<Period>("month");
  const [off, setOff] = useState(0);
  const [teamPick, setTeamPick] = useState(true);
  const [busy, setBusy] = useState(false);
  const today = todayKst();
  const lead = !!meta?.me.lead;
  const personal = !lead || !teamPick;
  const start = periodStartOf(type, today, off);
  const opts = (type === "year" ? [0, 1] : [0, 1, 2]).map((n) => {
    const st = periodStartOf(type, today, n);
    const word = type === "year" ? (n === 0 ? "올해" : "내년") : type === "quarter" ? ["이번 분기", "다음 분기", "다다음 분기"][n] : ["이번 달", "다음 달", "다다음 달"][n];
    return { v: String(n), label: `${word} · ${periodLabel({ periodType: type, periodStart: st }, true)}` };
  });
  const parentType = PARENT_OF[type];
  const placed = selected && parentType && selected.periodType === parentType && (selected.scope === "personal") === personal
    && selected.periodStart <= start && selected.periodEnd >= start ? selected.id : null;
  const make = async () => {
    const t = title.trim();
    if (!t || busy) return;
    setBusy(true);
    try {
      const d = await api<{ id?: number; goal?: { id: number } }>("/api/goals", { method: "POST",
        body: { title: t, periodType: type, periodStart: start, placedParentId: placed, scope: personal ? "personal" : "team" } });
      setTitle(""); setOpen(null); setOff(0);
      onMade(d.id ?? d.goal?.id ?? 0, personal);
    } catch (e) { onErr(e instanceof Error ? e.message : "만들지 못했습니다"); }
    finally { setBusy(false); }
  };
  return (
    <div className="ed-rel" ref={ref}>
      <button type="button" className="ed-btn pri gol-new" onClick={() => setOpen(open ? null : "new")}>{lead ? "+ 목표" : "+ 개인 목표"}</button>
      {open && (
        <div className="ed-optpop gol-newpop">
          {lead
            ? <Seg full value={teamPick ? "team" : "personal"} onChange={(v) => setTeamPick(v === "team")} options={[{ v: "team", label: "팀 목표" }, { v: "personal", label: "개인 목표" }]} />
            : <div className="gol-scope">개인 목표 — 나와 팀장만 봅니다. 팀 목표는 팀장이 만듭니다.</div>}
          <input className="ed-input" placeholder={personal ? "개인 목표 이름" : "팀 목표 이름"} value={title} onChange={(e) => setTitle(e.target.value)} autoFocus
                 onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) void make(); }} />
          <Seg full value={type} onChange={(v) => { setType(v); setOff(0); }} options={[{ v: "year", label: "연간" }, { v: "quarter", label: "분기" }, { v: "month", label: "월" }]} />
          <select className="ed-input" value={String(off)} onChange={(e) => setOff(Number(e.target.value))} aria-label="기간">
            {opts.map((o) => <option key={o.v} value={o.v}>{o.label}</option>)}
          </select>
          <div className="ft">
            <span>{placed && selected ? `상위 · ${selected.title}` : personal ? "개인 목표" : "팀 목표"}</span>
            <button type="button" className="ed-btn pri sm" disabled={!title.trim() || busy} onClick={() => void make()}>만들기</button>
          </div>
        </div>
      )}
    </div>
  );
}

/** 고치기 — 이름 · 기간 · 담당(팀 목표) · 상위 목표. 저장하면 서버가 진척 · 상위를 다시 맞춘다 */
function EditGoal({ g, all, meta, today, toast, done }: {
  g: GNode; all: Row[]; meta: Meta | null; today: string; toast: (t: string) => void; done: (saved: boolean) => Promise<void>;
}) {
  const [title, setTitle] = useState(g.title);
  const [start, setStart] = useState(g.periodStart);
  const [owner, setOwner] = useState<number | null>(g.ownerActorId ?? null);
  const [parent, setParent] = useState<number | null>(g.parentId);
  const [busy, setBusy] = useState(false);
  const span = g.periodType === "year" ? [-2, -1, 0, 1, 2] : g.periodType === "quarter" ? [-4, -3, -2, -1, 0, 1, 2, 3, 4] : [-6, -5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 6];
  const starts = Array.from(new Set([...span.map((n) => periodStartOf(g.periodType, today, n)), g.periodStart])).sort();
  const pType = PARENT_OF[g.periodType];
  const end = periodEndOf(g.periodType, start);
  const parents = pType ? all.filter((r) => r.g.periodType === pType && r.g.scope === g.scope && r.g.id !== g.id
    && (g.scope === "team" || r.g.ownerActorId === g.ownerActorId)) : [];
  const fits = (p: GNode) => p.periodStart <= start && p.periodEnd >= end;
  const save = async () => {
    const t = title.trim();
    if (!t) { toast("이름을 쓰세요"); return; }
    const body: Record<string, unknown> = {};
    if (t !== g.title) body.title = t;
    if (start !== g.periodStart) body.periodStart = start;
    if (g.scope === "team" && owner !== (g.ownerActorId ?? null)) body.ownerActorId = owner;
    if (parent !== g.parentId) body.parentId = parent;
    if (!Object.keys(body).length) { await done(false); return; }
    setBusy(true);
    try {
      const r = await api<{ moved?: { fromTitle?: string; toTitle?: string } }>(`/api/goals/${g.id}`, { method: "PUT", body });
      toast(r.moved ? "저장했습니다 · 기간에 맞춰 상위 목표가 바뀌었습니다" : "저장했습니다");
      await done(true);
    } catch (e) { toast(e instanceof Error ? e.message : "저장하지 못했습니다"); }
    finally { setBusy(false); }
  };
  return (
    <div className="gol-edit">
      <span className="ed-label">목표 고치기</span>
      <label><span>이름</span><input className="ed-input" value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} /></label>
      <label><span>기간</span>
        <select className="ed-input" value={start} onChange={(e) => setStart(e.target.value)}>
          {starts.map((st) => <option key={st} value={st}>{periodLabel({ periodType: g.periodType, periodStart: st }, true)}</option>)}
        </select>
      </label>
      {g.scope === "team" && (
        <label><span>담당</span>
          <select className="ed-input" value={owner ?? ""} onChange={(e) => setOwner(e.target.value ? Number(e.target.value) : null)}>
            <option value="">담당 없음(팀 전체)</option>
            {pickPeople(meta, [owner]).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
      )}
      {pType && (
        <label><span>상위 목표</span>
          <select className="ed-input" value={parent ?? ""} onChange={(e) => setParent(e.target.value ? Number(e.target.value) : null)}>
            <option value="">없음</option>
            {parents.map((r) => <option key={r.g.id} value={r.g.id}>{periodLabel(r.g, true)} · {r.g.title}{fits(r.g) ? "" : " (기간 밖)"}</option>)}
          </select>
        </label>
      )}
      <div className="row">
        <span style={{ flex: 1 }} />
        <button type="button" className="ed-btn sm" onClick={() => void done(false)}>취소</button>
        <button type="button" className="ed-btn sm pri" disabled={busy || !title.trim()} onClick={() => void save()}>저장</button>
      </div>
    </div>
  );
}

/** 보관함 — 보관한 목표(팀 목표 · 내 개인 목표). 「되살리기」는 고칠 수 있는 사람만 */
function GoalArchive({ meta, toast, onRestored }: { meta: Meta | null; toast: (t: string) => void; onRestored: (id: number) => void }) {
  const [list, setList] = useState<Archived[] | null>(null);
  const [err, setErr] = useState("");
  const load = useCallback(async () => {
    try { setList((await api<{ archived: Archived[] }>("/api/goals?archived=1")).archived); setErr(""); }
    catch (e) { setErr(e instanceof Error ? e.message : "불러오지 못했습니다"); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const restore = async (a: Archived) => {
    try {
      await api(`/api/goals/${a.id}`, { method: "PUT", body: { isActive: true } });
      window.dispatchEvent(new Event("ed:changed"));
      toast(`「${a.title}」 목표를 되살렸습니다`);
      onRestored(a.id);
    } catch (e) { toast(e instanceof Error ? e.message : "되살리지 못했습니다"); }
  };
  return (
    <section className="gol-tree gol-arch">
      <div className="in ed-scroll">
        {err && <div className="ed-err" style={{ padding: 12 }}>{err}</div>}
        {list === null && !err && <div className="ed-empty" style={{ padding: "14px 10px" }}>불러오는 중</div>}
        {list && list.length === 0 && <div className="ed-empty" style={{ padding: "14px 10px" }}>보관한 목표가 없습니다</div>}
        {list?.map((a) => {
          const can = canEditGoal(meta, { scope: a.scope, ownerActorId: a.scope === "personal" ? meta?.me.id : null });
          return (
            <div key={a.id} className="gol-ar">
              <span className="sc">{SCOPE[a.period_type]}{a.scope === "personal" ? " · 개인" : ""}</span>
              <div className="nm"><b>{a.title}</b><small>{periodLabel({ periodType: a.period_type, periodStart: a.period_start }, true)}{a.parent_title ? ` · 상위 ${a.parent_title}` : ""}{a.owner_name ? ` · ${a.owner_name}` : ""}</small></div>
              {can ? <button type="button" className="ed-btn sm" onClick={() => void restore(a)}>되살리기</button> : <small className="ro">팀장이 되살립니다</small>}
            </div>
          );
        })}
      </div>
    </section>
  );
}

/** 수치 목표(KPI) — 목표값 · 단위 · 현재값. 저장하면 서버가 달성률을 다시 센다 */
function Kpi({ g, toast }: { g: GNode; toast: (t: string) => void }) {
  const has = g.targetValue != null && g.targetValue > 0;
  const [edit, setEdit] = useState(false);
  const [target, setTarget] = useState(has ? String(g.targetValue) : "");
  const [unit, setUnit] = useState(g.targetMetric ?? "");
  const [cur, setCur] = useState(g.currentValue != null ? String(g.currentValue) : "");
  const put = async (body: Record<string, unknown>, msg: string) => {
    try { await api(`/api/goals/${g.id}`, { method: "PUT", body }); toast(msg); setEdit(false); window.dispatchEvent(new Event("ed:changed")); }
    catch (e) { toast(e instanceof Error ? e.message : "저장하지 못했습니다"); }
  };
  const num = (v: string) => (v.trim() === "" ? null : Number(v.replace(/,/g, "")));
  if (!has && !edit) return <button type="button" className="gol-kpi-add" onClick={() => setEdit(true)}>+ 수치 목표 (예: 설치 50대 · 매출 3억)</button>;
  if (edit) return (
    <div className="gol-kpi">
      <span className="ed-label">수치 목표</span>
      <div className="row">
        <input className="ed-input" inputMode="decimal" placeholder="목표값" value={target} onChange={(e) => setTarget(e.target.value)} aria-label="목표값" />
        <input className="ed-input" placeholder="단위(대 · 건 · 원)" value={unit} maxLength={20} onChange={(e) => setUnit(e.target.value)} aria-label="단위" />
        <input className="ed-input" inputMode="decimal" placeholder="현재값" value={cur} onChange={(e) => setCur(e.target.value)} aria-label="현재값" />
      </div>
      <div className="row">
        {has && <button type="button" className="ed-btn sm gh" onClick={() => void put({ targetValue: null, currentValue: null, targetMetric: null }, "수치 목표를 뺐습니다 · 업무 완료율로 셉니다")}>수치 목표 빼기</button>}
        <span style={{ flex: 1 }} />
        <button type="button" className="ed-btn sm" onClick={() => setEdit(false)}>취소</button>
        <button type="button" className="ed-btn sm pri" disabled={!(num(target)! > 0)}
                onClick={() => void put({ targetValue: num(target), targetMetric: unit.trim() || null, currentValue: num(cur) }, "수치 목표를 저장했습니다")}>저장</button>
      </div>
    </div>
  );
  const pct = g.currentValue != null ? Math.round((g.currentValue / g.targetValue!) * 100) : null;
  return (
    <div className="gol-kpi">
      <div className="kh"><span className="ed-label">수치 목표</span><button type="button" className="ed" onClick={() => setEdit(true)}>고치기</button></div>
      <div className="v"><b className="tn">{g.currentValue != null ? g.currentValue.toLocaleString() : "—"}</b><span>/ {g.targetValue!.toLocaleString()}{g.targetMetric ?? ""}</span>{pct != null && <em className="tn">{pct}%</em>}</div>
      <div className="row">
        <input className="ed-input" inputMode="decimal" placeholder="현재값 갱신" value={cur} onChange={(e) => setCur(e.target.value)} aria-label="현재값"
               onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); void put({ currentValue: num(cur) }, "현재값을 갱신했습니다"); } }} />
        <button type="button" className="ed-btn sm pri" onClick={() => void put({ currentValue: num(cur) }, "현재값을 갱신했습니다")}>갱신</button>
      </div>
    </div>
  );
}
