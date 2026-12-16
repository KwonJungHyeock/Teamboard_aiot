"use client";

// 전체 업무 — 성격별 4레인 + 일괄 처리 (DESIGN.md 5.6 · tasks.dc.html).
//   레인: 지남 / 진행 중(진행 + 검토, 행에 「검토」) / 예정(시작 전) / 완료 — 칸 제목 옆에 건수.
//   필터 세그먼트는 다른 레인을 흐리게 한다. 좁은 화면(휴대폰)에서는 고른 칸 하나만 보인다.
//   위에 한 줄 등록창(내 업무와 같은 것). 행을 누르면 상세 드로어(?task=), 앞의 체크박스로 고르면 아래 가운데 일괄 처리 바
//   (완료 · 기한 +7일 · 기한 날짜 · 담당 · 우선순위 · 검토로 · 삭제).
//   거르기(검색 · 담당 · 카테고리 · 공개 범위 · 중단 포함)는 주소에 남는다 — 새로 고침해도 그대로, 「이 조건 저장」으로 이름 붙여 둔다.
//   CSV 는 서버가 만든다(/api/tasks/csv?view=ed — 화면과 같은 거르기 함수, 엑셀 수식 막기).
//   키보드: N = 새 업무 칸 · / = 검색 칸.
//   완료한 지 60일 넘은 업무는 기본으로 받지 않는다 — 「오래된 완료도 보기」.
import { useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { addDays, diffDays, lookOf, mdw, priorityRank, PRIORITY_OPTS, RECUR_LABEL, todayKst, type EdTask, type Look } from "@/lib/ed/core";
import { edFilterEntries, FILTER_KEYS, laneOf, matchEdFilter, parseEdFilter, type Lane } from "@/lib/task-filter";
import { PriBadge } from "../Pri";
import Composer from "../Composer";
import { DateIn } from "../AddModal";
import { DONE_DAYS, deleteTask, patchTask, restoreTask, useMeta, useTasks } from "../data";
import { api, emitChanged, Seg, useTaskKeys, useToast } from "../ui";

type Filter = "all" | Lane;
const LANES: { k: Lane; label: string }[] = [
  { k: "over", label: "지남" }, { k: "doing", label: "진행 중" }, { k: "todo", label: "예정" }, { k: "done", label: "완료" },
];
const SHADES = ["var(--ink)", "color-mix(in oklch, var(--ink) 70%, var(--panel2))", "color-mix(in oklch, var(--ink) 48%, var(--panel2))",
  "color-mix(in oklch, var(--ink) 30%, var(--panel2))", "color-mix(in oklch, var(--ink) 18%, var(--panel2))"];

interface SavedView { id: number; name: string; filters: Record<string, string> }

function dueText(t: EdTask, look: Look, today: string): string {
  if (look === "done") return "완료";
  if (!t.dueDate) return "—";
  const n = diffDays(t.dueDate, today);
  if (n < 0) return `${-n}일 지남`;
  if (n === 0) return "오늘";
  return mdw(t.dueDate);
}

export default function Tasks() {
  const router = useRouter();
  const path = usePathname();
  const meta = useMeta();
  const [allDone, setAllDone] = useState(false);
  const { tasks, truncated } = useTasks("", { allDone });
  const today = todayKst();
  const sp = useSearchParams();
  // 거르기는 주소가 기억한다 — `?f=over&who=3&q=…` (업무 현황 · 성과 분석 · 일정에서 넘어올 때도 같은 이름)
  const f = useMemo(() => parseEdFilter(sp), [sp]);
  const filter: Filter = f.lane;
  const who = f.who, area = f.area, noDue = f.noDue;
  const setParams = (next: Record<string, string | null>) => {
    const n = new URLSearchParams(sp.toString());
    for (const [k, v] of Object.entries(next)) { if (v) n.set(k, v); else n.delete(k); }
    router.replace(n.toString() ? `${path}?${n}` : path, { scroll: false });
  };
  const setParam = (k: string, v: string | null) => setParams({ [k]: v });
  const setFilter = (v: Filter) => setParam("f", v === "all" ? null : v);
  const areaName = area ? meta?.areas.find((a) => a.id === area)?.name ?? null : null;
  const whoName = who ? meta?.people.find((p) => p.id === who)?.name ?? null : null;
  // 검색 — 치는 동안은 칸에만, 잠깐 멈추면 주소에
  const [q, setQ] = useState(f.q);
  useEffect(() => { setQ(f.q); }, [f.q]);
  useEffect(() => {
    if (q === f.q) return;
    const t = setTimeout(() => setParam("q", q.trim() ? q : null), 350);
    return () => clearTimeout(t);
  }, [q]); // eslint-disable-line react-hooks/exhaustive-deps
  const search = useRef<HTMLInputElement>(null);
  useTaskKeys({ slash: () => search.current?.focus() });

  const [sel, setSel] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const [toast, showToast] = useToast();
  // 좁은 화면 — 고른 칸 하나만
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const m = window.matchMedia("(max-width: 719px)");
    const on = () => setNarrow(m.matches);
    on(); m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !document.querySelector(".ed-drawer, .ed-modal")) setSel([]); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const fq = { ...f, q };
  const list = useMemo(() => (tasks ?? []).filter((t) => matchEdFilter(t, fq)),
    [tasks, who, area, noDue, f.vis, f.dropped, q]); // eslint-disable-line react-hooks/exhaustive-deps

  // 이니셜 — 같은 첫 글자가 겹치면 뒤 사람은 끝 글자(박주희 「박」 · 박정길 「길」)
  const initials = useMemo(() => {
    const m = new Map<number, string>(); const used = new Set<string>();
    for (const p of meta?.people ?? []) {
      const n = p.name.trim(); let c = n.charAt(0);
      if (used.has(c) && n.length > 1) c = n.charAt(n.length - 1);
      used.add(c); m.set(p.id, c);
    }
    return m;
  }, [meta]);
  // 구성 막대 농도 — 사람을 색이 아니라 ink 농도 다섯 단계로(업무가 많은 순)
  const shade = useMemo(() => {
    const cnt = new Map<number, number>();
    for (const t of list) if (t.assigneeId) cnt.set(t.assigneeId, (cnt.get(t.assigneeId) ?? 0) + 1);
    const order = Array.from(cnt.entries()).sort((a, b) => b[1] - a[1]).map(([id]) => id);
    return new Map(order.map((id, i) => [id, SHADES[Math.min(i, 4)]]));
  }, [list]);

  const lanes = useMemo(() => LANES.map((L) => {
    // 중단은 끝난 일이다 — 「완료」 칸에 「중단」 표시로. 칸 나누기는 CSV 와 같은 함수(laneOf)
    const xs = list.filter((t) => laneOf(t, today) === L.k).map((t) => ({ t, look: (t.status === "dropped" ? "done" : lookOf(t, today)) as Look }));
    xs.sort((a, b) => {
      if (L.k === "done") return (b.t.completedAt ?? b.t.dueDate ?? "").localeCompare(a.t.completedAt ?? a.t.dueDate ?? "");
      return priorityRank(a.t.priority) - priorityRank(b.t.priority) || (a.t.dueDate ?? "9999").localeCompare(b.t.dueDate ?? "9999") || a.t.id - b.t.id;
    });
    const share = new Map<number, number>();
    for (const x of xs) if (x.t.assigneeId) share.set(x.t.assigneeId, (share.get(x.t.assigneeId) ?? 0) + 1);
    return { ...L, xs, share: Array.from(share.entries()).sort((a, b) => b[1] - a[1]) };
  }), [list, today]);
  // 휴대폰에서 「전체」면 — 지남이 있으면 지남, 없으면 진행 중부터
  const mobileLane: Lane = filter !== "all" ? filter : (lanes.find((l) => l.k !== "done" && l.xs.length)?.k ?? "doing");

  const toggle = (id: number) => setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const open = (id: number) => { const n = new URLSearchParams(sp.toString()); n.set("task", String(id)); router.push(`${path}?${n}`, { scroll: false }); };

  /** 고른 업무에 한꺼번에 — 끝나면 바뀐 건만 다시 받는다 */
  const bulk = async (label: string, body: (t: EdTask) => Record<string, unknown>, undo?: (t: EdTask) => Record<string, unknown>) => {
    if (busy) return;
    setBusy(true);
    const ids = sel; const byId = new Map(list.map((t) => [t.id, t]));
    const ok: EdTask[] = []; let fail = 0, nexts = 0;
    for (const id of ids) {
      const t = byId.get(id); if (!t) continue;
      try { const r = await patchTask(id, body(t), true); ok.push(t); if (r.next) nexts++; } catch { fail++; }
    }
    setSel([]); setBusy(false); emitChanged({ taskIds: ok.map((t) => t.id) });
    const msg = `${fail ? `${ok.length}건 ${label} · ${fail}건 실패` : `${ok.length}건을 ${label}`}${nexts ? ` · 반복 업무 다음 회차 ${nexts}건` : ""}`;
    showToast(msg, undo && ok.length ? { label: "되돌리기", run: () => void (async () => {
      for (const t of ok) await patchTask(t.id, undo(t), true).catch(() => {});
      emitChanged({ taskIds: ok.map((t) => t.id) }); showToast("되돌렸습니다");
    })() } : undefined);
  };
  const bulkDelete = async () => {
    if (busy || !window.confirm(`고른 업무 ${sel.length}건을 지울까요?\n지운 뒤 5초 안에 「되돌리기」로 되살릴 수 있습니다.`)) return;
    setBusy(true);
    const gone: number[] = []; let fail = 0; let why = "";
    for (const id of sel) { try { await deleteTask(id, true); gone.push(id); } catch (e) { fail++; why = e instanceof Error ? e.message : ""; } }
    setSel([]); setBusy(false); emitChanged({ taskIds: gone });
    showToast(fail ? `${gone.length}건 지움 · ${fail}건 못 지움${why ? ` (${why})` : ""}` : `${gone.length}건을 지웠습니다`,
      gone.length ? { label: "되돌리기", run: () => void (async () => {
        for (const id of gone) await restoreTask(id, true).catch(() => {});
        emitChanged({ taskIds: gone }); showToast("되살렸습니다");
      })() } : undefined);
  };

  // ── 저장한 조건 (saved-views · 개인) ──
  const [views, setViews] = useState<SavedView[]>([]);
  const loadViews = async () => {
    try {
      const d = await api<{ views: SavedView[] }>("/api/saved-views?target=tasks");
      // 옛 업무 목록의 뷰와 섞이지 않게 — 이 화면에서 저장한 것만(v=ed)
      setViews(d.views.filter((v) => v.filters?.v === "ed"));
    } catch { /* 목록만 비운다 */ }
  };
  useEffect(() => { void loadViews(); }, []);
  const entries = edFilterEntries(fq);
  const curKey = entries.map(([k, v]) => `${k}=${v}`).sort().join("&");
  const viewKey = (v: SavedView) => Object.entries(v.filters).filter(([k]) => k !== "v").map(([k, x]) => `${k}=${x}`).sort().join("&");
  const saveView = async () => {
    const name = window.prompt("이 조건의 이름 (예: 이번 주 내 지남)")?.trim();
    if (!name) return;
    try {
      await api("/api/saved-views", { method: "POST", body: { name, target: "tasks", filters: { v: "ed", ...Object.fromEntries(entries) } } });
      await loadViews(); showToast(`「${name}」 조건을 저장했습니다`);
    } catch (e) { showToast(e instanceof Error ? e.message : "저장하지 못했습니다"); }
  };
  const applyView = (v: SavedView) => {
    const n = new URLSearchParams();
    for (const [k, x] of Object.entries(v.filters)) if (k !== "v" && (FILTER_KEYS as readonly string[]).includes(k)) n.set(k, x);
    setQ(n.get("q") ?? "");
    router.replace(n.toString() ? `${path}?${n}` : path, { scroll: false });
  };
  const dropView = async (v: SavedView) => {
    if (!window.confirm(`저장한 조건 「${v.name}」을(를) 지울까요?`)) return;
    try { await api(`/api/saved-views?id=${v.id}`, { method: "DELETE" }); await loadViews(); } catch (e) { showToast(e instanceof Error ? e.message : "지우지 못했습니다"); }
  };
  const clearAll = () => { setQ(""); const n = new URLSearchParams(sp.toString()); FILTER_KEYS.forEach((k) => n.delete(k)); router.replace(n.toString() ? `${path}?${n}` : path, { scroll: false }); };

  // CSV — 서버가 만든다(화면과 같은 거르기 · 엑셀 수식 막기 · 우선순위 · 함께하는 사람 칸)
  const csvHref = `/api/tasks/csv?${new URLSearchParams([["view", "ed"], ...entries, ...(allDone ? [] : [["doneDays", String(DONE_DAYS)]])]).toString()}`;
  const [bulkDue, setBulkDue] = useState("");

  return (
    <div className="tsk">
      <div className="tsk-head">
        <h1 className="ed-h1">전체 업무</h1>
        <a className="tsk-csv" href={csvHref} download>CSV 내보내기</a>
      </div>
      <Composer hotkey />
      <div className="tsk-bar">
        <Seg value={narrow ? mobileLane : filter} onChange={(v) => setFilter(v as Filter)} className="tsk-seg"
             options={[...(narrow ? [] : [{ v: "all" as Filter, label: "전체" }]),
               ...lanes.map((l) => ({ v: l.k as Filter, label: l.label, n: tasks ? l.xs.length : undefined }))]} />
        {who && <span className="tsk-who"><i>{whoName ? whoName.charAt(0) : "?"}</i>{whoName ?? "담당"}<button type="button" onClick={() => setParam("who", null)} aria-label="담당 조건 지우기">✕</button></span>}
        {area && <span className="tsk-who"><i>#</i>{areaName ?? "카테고리"}<button type="button" onClick={() => setParam("area", null)} aria-label="카테고리 조건 지우기">✕</button></span>}
        {noDue && <span className="tsk-who"><i>—</i>기한 없음<button type="button" onClick={() => setParam("due", null)} aria-label="기한 조건 지우기">✕</button></span>}
        {entries.length > 0 && <button type="button" className="tsk-clear" onClick={clearAll}>조건 지우기</button>}
        {entries.length > 0 && !views.some((v) => viewKey(v) === curKey) && <button type="button" className="tsk-clear" onClick={() => void saveView()}>이 조건 저장</button>}
      </div>
      {views.length > 0 && (
        <div className="tsk-views" aria-label="저장한 조건">
          <span>저장한 조건</span>
          {views.map((v) => (
            <span key={v.id} className={`tsk-view${viewKey(v) === curKey ? " on" : ""}`}>
              <button type="button" onClick={() => applyView(v)}>{v.name}</button>
              <button type="button" className="x" onClick={() => void dropView(v)} aria-label={`${v.name} 지우기`}>✕</button>
            </span>
          ))}
        </div>
      )}
      <div className="tsk-find">
        <input ref={search} className="ed-input tsk-q" type="search" placeholder="업무 검색 — 제목 · 설명 · 담당 · 카테고리  ( / )" value={q} onChange={(e) => setQ(e.target.value)} aria-label="업무 검색" />
        <select className="ed-input" aria-label="담당" value={who ?? ""} onChange={(e) => setParam("who", e.target.value || null)}>
          <option value="">담당 전체</option>
          {(meta?.people ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <select className="ed-input" aria-label="카테고리" value={area ?? ""} onChange={(e) => setParam("area", e.target.value || null)}>
          <option value="">카테고리 전체</option>
          {(meta?.areas ?? []).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
        <select className="ed-input" aria-label="공개 범위" value={f.vis} onChange={(e) => setParam("vis", e.target.value === "all" ? null : e.target.value)}>
          <option value="all">공개 범위 전체</option><option value="team">팀 공개</option><option value="private">비공개(나만)</option>
        </select>
        <label className="tsk-chk"><input type="checkbox" checked={f.dropped} onChange={(e) => setParam("drop", e.target.checked ? "1" : null)} />중단 포함</label>
      </div>
      {truncated && <div className="tsk-note">업무가 많아 일부만 보입니다 — 담당 · 카테고리로 좁혀 주세요.</div>}
      <section className={`tsk-lanes${narrow ? " one" : ""}`} data-user-text>
        {lanes.map((l, li) => {
          const dim = filter !== "all" && filter !== l.k;
          const hidden = narrow && l.k !== mobileLane;
          const hot = l.k === "over" && l.xs.length > 0;
          if (hidden) return null;
          return (
            <div key={l.k} className={`tsk-lane l-${l.k}${dim && !narrow ? " dim" : ""}${hot ? " hot" : ""}`} style={{ animationDelay: `${li * 0.06}s` }}>
              <div className="tsk-lh">
                <div className="t"><span>{l.label}{tasks && <b className="tn">{l.xs.length}</b>}</span><i className={hot ? "ping" : undefined} /></div>
                <div className="sh" style={{ animationDelay: `${0.35 + li * 0.08}s` }}>
                  {l.share.map(([pid, n]) => <span key={pid} style={{ flexGrow: n, background: shade.get(pid) }} title={meta?.people.find((p) => p.id === pid)?.name} />)}
                </div>
              </div>
              <div className="tsk-rows ed-scroll">
                {l.xs.map(({ t, look }, i) => {
                  const on = sel.includes(t.id);
                  const done = look === "done";
                  return (
                    <div key={t.id} role="button" tabIndex={0} className={`tsk-row${on ? " on" : ""}${done ? " done" : ""}`}
                         style={{ animationDelay: `${0.1 + li * 0.06 + Math.min(i, 8) * 0.03}s` }}
                         onClick={() => (sel.length ? toggle(t.id) : open(t.id))}
                         onKeyDown={(e) => { if (e.key === "Enter") open(t.id); if (e.key === " ") { e.preventDefault(); toggle(t.id); } }}>
                      <label className="tsk-ck" onClick={(e) => e.stopPropagation()}>
                        <input type="checkbox" checked={on} onChange={() => toggle(t.id)} aria-label={`${t.title} 고르기`} />
                      </label>
                      <div className="tt"><span>{t.title}</span><PriBadge p={t.priority} />{t.status === "review" && !done && <em>검토</em>}{t.status === "hold" && <em className="hold">보류</em>}
                        {t.status === "dropped" && <em className="drop">중단</em>}{t.visibility === "private" && <em className="pv">비공개</em>}
                        {t.recur && RECUR_LABEL[t.recur] && <em className="rc" title="반복 업무">↻ {RECUR_LABEL[t.recur]}</em>}</div>
                      <span className="tsk-face" title={t.assigneeName ?? "담당 없음"}>{(t.assigneeId ? initials.get(t.assigneeId) : null) ?? (t.assigneeName ?? "?").charAt(0)}</span>
                      <span className={`du${look === "over" ? " red" : t.dueDate === today && !done ? " now" : ""}`}>{dueText(t, look, today)}</span>
                    </div>
                  );
                })}
                {tasks && l.xs.length === 0 && <div className="tsk-empty">없음</div>}
                {tasks && l.k === "done" && (
                  <button type="button" className="tsk-old" onClick={() => setAllDone((x) => !x)}>
                    {allDone ? `최근 ${DONE_DAYS}일 완료만 보기` : `완료 · 최근 ${DONE_DAYS}일 · 오래된 완료도 보기`}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </section>
      {sel.length > 0 && (
        <div className="tsk-bulk" role="toolbar" aria-label="일괄 처리">
          <span>{sel.length}건 선택</span>
          <button type="button" className="pri" disabled={busy} onClick={() => void bulk("완료 처리했어요", () => ({ status: "done" }), (t) => ({ status: t.status }))}>완료</button>
          <button type="button" disabled={busy} onClick={() => void bulk("7일 미뤘어요", (t) => ({ dueDate: addDays(t.dueDate ?? today, 7) }), (t) => ({ dueDate: t.dueDate }))}>기한 +7일</button>
          <label className="tsk-bk-f" title="기한 날짜로">
            <span>기한</span>
            <DateIn label="고른 업무 기한" value={bulkDue} onChange={(v) => { setBulkDue(""); if (v) void bulk(`기한을 ${mdw(v)}로 바꿨어요`, (t) => ({ dueDate: v, ...(t.startDate && t.startDate > v ? { startDate: null } : {}) }), (t) => ({ dueDate: t.dueDate, startDate: t.startDate })); }} />
          </label>
          <select aria-label="담당 바꾸기" value="" disabled={busy}
                  onChange={(e) => { const p = meta?.people.find((x) => x.id === Number(e.target.value)); if (p && window.confirm(`고른 ${sel.length}건의 담당을 ${p.name} 님으로 바로 바꿀까요?\n(나만 보는 업무는 바뀌지 않습니다)`)) void bulk(`담당을 ${p.name} 님으로 바꿨어요`, () => ({ assigneeId: p.id }), (t) => ({ assigneeId: t.assigneeId })); }}>
            <option value="">담당…</option>
            {(meta?.people ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <select aria-label="우선순위 바꾸기" value="" disabled={busy}
                  onChange={(e) => { const v = e.target.value; const o = PRIORITY_OPTS.find((x) => x.v === v); if (o) void bulk(`우선순위를 ${o.label}(으)로 바꿨어요`, () => ({ priority: v }), (t) => ({ priority: t.priority ?? "mid" })); }}>
            <option value="">우선순위…</option>
            {PRIORITY_OPTS.map((o) => <option key={o.v} value={o.v}>{o.label}</option>)}
          </select>
          <button type="button" disabled={busy} onClick={() => void bulk("검토로 옮겼어요", () => ({ status: "review" }), (t) => ({ status: t.status }))}>검토로</button>
          <button type="button" className="red" disabled={busy} onClick={() => void bulkDelete()}>삭제</button>
          <button type="button" onClick={() => setSel([])}>해제</button>
        </div>
      )}
      {toast}
    </div>
  );
}
