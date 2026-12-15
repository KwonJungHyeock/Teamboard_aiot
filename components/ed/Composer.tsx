"use client";

// 한 줄 등록창 — 모든 업무 화면이 같은 모양 · 같은 문법을 쓴다(2026-12 점검: 칩형 · 토큰형 둘을 하나로).
//   `@담당 ~마감 #목표(또는 카테고리)` + Enter. 알아본 값은 토큰 알약으로 보이고, 제목에서는 **알아본 낱말만** 빠진다.
//   `···` 옵션 — 담당 · 카테고리(고르거나 적기) · 기한 달력 · 목표.
//   칸을 누르면 아래에 문법 안내 · 기한 추천(오늘 · 내일 · 이번 주 금요일 · 다음 주)이 뜬다. 카테고리는 마지막에 고른 것을 기억한다.
//   담당을 남으로 고르면 [바로 맡기기 | 요청으로 보내기] — 요청은 받는 사람이 수락해야 업무가 된다(업무 요청과 같은 길).
// 맨 앞 [업무 | 일정] — 일정은 제목 · 시작일~종료일 · [팀 | 나만] (팀 → /api/events, 나만 → /api/personal-events).
// `자세히` — 같은 값을 담아 등록 창(AddModal)을 연다. 조합 중(한글) Enter 는 무시한다.
import { useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { catColor, dueFromWord, isEnter, md, parseLine, todayKst, wd, addDays, weekday, mondayOf } from "@/lib/ed/core";
import { areaOpts, createTask, goalOpts, lastArea, makeArea, rememberArea, sendRequest, useMeta, type GoalLite } from "./data";
import Combo from "./Combo";
import { api, emitChanged, Seg, usePop, useTaskKeys, useToast } from "./ui";
import AddModal, { DateIn, type AddPreset } from "./AddModal";
import "../../app/ed-taskkit.css";

const DUE_OPTS = (today: string) => [
  { label: "오늘", v: today },
  { label: "내일", v: addDays(today, 1) },
  { label: "이번 주 금요일", v: addDays(today, (5 - weekday(today) + 7) % 7) },
  { label: "다음 주", v: addDays(mondayOf(today), 7) },
];
const goalShort = (g: GoalLite) => g.title.length > 14 ? `${g.title.slice(0, 14)}…` : g.title;

export default function Composer({ placeholder, presetWho, onAdded, autoFocusKey, hotkey }: {
  placeholder?: string; presetWho?: number | null; onAdded?: (id: number, title: string) => void; autoFocusKey?: number;
  /** N 키로 이 칸에 — 업무 화면에서만 켠다 */
  hotkey?: boolean;
}) {
  const meta = useMeta();
  const today = todayKst();
  const [text, setText] = useState("");
  const [pick, setPick] = useState<{ who?: number; due?: string | null; goal?: number | null; area?: number | null }>({});
  const [send, setSend] = useState<"assign" | "request">("assign");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [focus, setFocus] = useState(false);
  const [open, setOpen, ref] = usePop<"opts">();
  const input = useRef<HTMLInputElement>(null);
  const [mode, setMode] = useState<"task" | "event">("task");
  const [ev, setEv] = useState<{ start: string; end: string; scope: "team" | "me" }>({ start: today, end: today, scope: "team" });
  const [toast, showToast] = useToast();
  const router = useRouter();
  const path = usePathname();
  const [detail, setDetail] = useState<AddPreset | null>(null);
  useTaskKeys({ n: hotkey ? () => { setMode("task"); input.current?.focus(); } : undefined });

  useEffect(() => { if (presetWho) { setPick((p) => ({ ...p, who: presetWho })); input.current?.focus(); } }, [presetWho, autoFocusKey]);

  // 문법으로 인식한 값 — 직접 고른 값보다 앞선다(타이핑하면 덮는다). 못 알아본 낱말은 제목에 그대로 남는다
  const raw = useMemo(() => parseLine(text), [text]);
  const auto = useMemo(() => {
    const r: { who?: number; due?: string; goal?: number; area?: number } = {};
    if (!meta) return r;
    if (raw.who) {
      const w = raw.who === "나" ? meta.me : meta.people.find((p) => p.name === raw.who || p.name.startsWith(raw.who!));
      if (w) r.who = w.id;
    }
    if (raw.due) { const d = dueFromWord(raw.due, today); if (d) r.due = d; }
    if (raw.tag) {
      const g = meta.goals.find((x) => x.periodType !== "year" && x.title.includes(raw.tag!));
      if (g) r.goal = g.id;
      const a = meta.areas.find((x) => x.name === raw.tag || x.name.startsWith(raw.tag!));
      if (a) r.area = a.id;
    }
    return r;
  }, [raw, meta, today]);
  const parsed = useMemo(() => parseLine(text, { who: auto.who !== undefined, due: auto.due !== undefined, tag: auto.goal !== undefined || auto.area !== undefined }), [text, auto]);

  // 카테고리 — 고르지 않았으면 이 브라우저에서 마지막에 고른 것(지워졌으면 기타)
  const [remembered, setRemembered] = useState<number | null>(null);
  useEffect(() => { setRemembered(lastArea()); }, []);
  const rememberedOk = meta && remembered && meta.areas.some((a) => a.id === remembered) ? remembered : null;

  const me = meta?.me.id;
  const who = auto.who ?? pick.who ?? me;
  const due = auto.due ?? (pick.due === undefined ? null : pick.due);
  const goal = auto.goal ?? pick.goal ?? null;
  const area = auto.area ?? (pick.area === undefined ? rememberedOk : pick.area);
  const whoName = meta?.people.find((p) => p.id === who)?.name;
  const goalObj = meta?.goals.find((g) => g.id === goal);
  const toOther = !!who && who !== me;
  const asRequest = toOther && send === "request";
  const dueLabel = (d: string | null) => {
    if (!d) return "마감 없음";
    const o = DUE_OPTS(today).find((x) => x.v === d);
    return o ? o.label : `${md(d)}(${wd(d)})`;
  };

  const openTask = (id: number) => router.push(`${path}?task=${id}`, { scroll: false });
  const openDetail = () => {
    setDetail({ title: parsed.title || text.trim(), kind: mode, start: mode === "task" ? (due ?? undefined) : ev.start, end: mode === "event" ? ev.end : undefined,
      ...(mode === "task" ? { who: who ?? undefined, area: area ?? null, goal, send: toOther ? send : undefined } : {}) });
    setText("");
  };
  const detailNode = detail && <AddModal preset={detail} onClose={() => setDetail(null)}
    onDone={(msg, id) => { showToast(msg, id ? { label: "열기", run: () => openTask(id) } : undefined); if (id) onAdded?.(id, ""); }} />;
  const detailBtn = <button type="button" className="ed-comp-more" onClick={openDetail} title="기간 · 카테고리 · 반복 · 공개까지 등록 창에서">자세히</button>;

  const ready = parsed.title.length > 0 && !busy;
  const add = async () => {
    if (!ready || !meta || !who) return;
    setBusy(true); setErr("");
    try {
      if (asRequest) {
        await sendRequest({ toId: who, title: parsed.title, dueDate: due, priority: "mid" });
        setText(""); setPick({}); setSend("assign");
        showToast(`${whoName ?? ""} 님에게 요청했습니다 · 수락하면 업무가 됩니다`, { label: "요청 보기", run: () => router.push("/v3/requests") });
      } else {
        const body: Record<string, unknown> = { title: parsed.title, assigneeId: who, dueDate: due, status: "todo" };
        if (area) body.areaId = area;
        if (goal) body.goalIds = [goal];
        const { id } = await createTask(body);
        rememberArea(area); if (area) setRemembered(area);
        setText(""); setPick({}); setSend("assign");
        if (onAdded) onAdded(id, parsed.title);
        else showToast(`업무 등록 · ${due ? md(due) : "기한 없음"}`, id ? { label: "열기", run: () => openTask(id) } : undefined);
      }
    } catch (e) { setErr(e instanceof Error ? e.message : "추가하지 못했습니다"); }
    finally { setBusy(false); input.current?.focus(); }
  };

  // ── 일정 ──────────────────────────────────────────────────────
  const evTitle = text.trim();
  const evReady = evTitle.length > 0 && !!ev.start && !!ev.end && ev.end >= ev.start && !busy;
  const addEvent = async () => {
    if (!evReady) return;
    setBusy(true); setErr("");
    try {
      const body = { title: evTitle, startDate: ev.start, endDate: ev.end };
      await api(ev.scope === "team" ? "/api/events" : "/api/personal-events", { method: "POST", body });
      emitChanged();
      setText("");
      showToast(`일정 추가 · ${md(ev.start)}${ev.end !== ev.start ? `~${md(ev.end)}` : ""}${ev.scope === "me" ? " · 나만" : ""}`,
        { label: "달력 보기", run: () => router.push("/v3/calendar") });
    } catch (e) { setErr(e instanceof Error ? e.message : "추가하지 못했습니다"); }
    finally { setBusy(false); input.current?.focus(); }
  };
  const modeSw = (
    <Seg className="ev-sw" value={mode} onChange={(m) => { setMode(m); setErr(""); setOpen(null); input.current?.focus(); }}
         options={[{ v: "task", label: "업무" }, { v: "event", label: "일정" }]} />
  );

  if (mode === "event") {
    const onKey = (e: React.KeyboardEvent) => { if (isEnter(e)) { e.preventDefault(); void addEvent(); } };
    return (
      <div className="ed-comp ev tk">
        {modeSw}
        <input ref={input} value={text} maxLength={120} onChange={(e) => setText(e.target.value)} onKeyDown={onKey}
               placeholder="일정 이름 (박람회 · 교육 …)" aria-label="새 일정" />
        <div className="ev-opts">
          <div className="ev-when">
            <input type="date" className="ev-d" value={ev.start} aria-label="시작일" onKeyDown={onKey}
                   onChange={(e) => { const v = e.target.value; setEv((x) => ({ ...x, start: v, end: v && x.end < v ? v : x.end })); }} />
            <span>~</span>
            <input type="date" className="ev-d" value={ev.end} min={ev.start} aria-label="종료일" onKeyDown={onKey}
                   onChange={(e) => { const v = e.target.value; setEv((x) => ({ ...x, end: v })); }} />
          </div>
          <Seg className="ev-sc" value={ev.scope} onChange={(v) => setEv((x) => ({ ...x, scope: v }))}
               options={[{ v: "team", label: "팀" }, { v: "me", label: "나만" }]} />
          {detailBtn}
          <button type="button" className={`add${evReady ? "" : " off"}`} onClick={() => void addEvent()} disabled={!evReady}>추가</button>
        </div>
        {err && <div className="cerr">{err}</div>}
        {toast}{detailNode}
      </div>
    );
  }

  const tokens: { label: string; cls: string; dot?: string }[] = [];
  if (toOther && whoName) tokens.push({ label: `@${whoName}`, cls: "acc" });
  const areaName = meta?.areas.find((a) => a.id === area)?.name;
  if (areaName) tokens.push({ label: areaName, cls: "", dot: catColor(areaName) });
  if (due) tokens.push({ label: dueLabel(due), cls: "amb" });
  if (goalObj) tokens.push({ label: `${goalShort(goalObj)} 목표`, cls: "" });
  const showHint = (focus || !!text) && !open;
  return (
    <div className="cp-wrap" ref={ref}
         onFocus={() => setFocus(true)} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setFocus(false); }}>
      <div className="ed-comp tk">
        {modeSw}
        <input ref={input} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (isEnter(e)) { e.preventDefault(); void add(); } }}
               placeholder={placeholder ?? `할 일 — @담당 ~마감 #목표 · Enter${hotkey ? "  (N)" : ""}`} aria-label="새 업무" />
        <div className="toks">{tokens.map((t) => <span key={t.label} className={`tkn ${t.cls}`}>{t.dot && <i style={{ background: t.dot }} />}{t.label}</span>)}</div>
        <div className="ed-rel">
          <button type="button" className={`more${open === "opts" ? " on" : ""}`} title="옵션" aria-label="담당 · 카테고리 · 기한 · 목표" onClick={() => setOpen(open === "opts" ? null : "opts")}>···</button>
          {open === "opts" && meta && (
            <div className="ed-optpop cp-opts">
              <label className="cp-f"><span>담당</span>
                <select className="ed-input" value={who ?? ""} onChange={(e) => setPick((x) => ({ ...x, who: Number(e.target.value) }))}>
                  {meta.people.map((p) => <option key={p.id} value={p.id}>{p.id === meta.me.id ? `나 · ${p.name}` : p.name}</option>)}
                </select>
              </label>
              <div className="cp-f"><span>카테고리</span>
                <Combo label="카테고리" value={area ?? null} options={areaOpts(meta)} none="기타" onPick={(id) => setPick((x) => ({ ...x, area: id }))}
                       onCreate={async (name) => { try { const id = await makeArea(name); setPick((x) => ({ ...x, area: id })); } catch (e) { setErr(e instanceof Error ? e.message : "만들지 못했습니다"); } }} />
              </div>
              <div className="cp-f"><span>기한</span>
                <DateIn label="기한" value={due ?? ""} onChange={(v) => setPick((x) => ({ ...x, due: v || null }))} />
              </div>
              <div className="cp-f"><span>목표</span>
                <Combo label="목표" value={goal} options={goalOpts(meta, false)} none="없음" onPick={(id) => setPick((x) => ({ ...x, goal: id }))} />
              </div>
            </div>
          )}
        </div>
        {detailBtn}
        <button type="button" className={`add${ready ? "" : " off"}`} onClick={() => void add()} disabled={!ready}>{asRequest ? "요청" : "추가"}</button>
        {err && <div className="cerr">{err}</div>}
      </div>
      {(showHint || toOther) && (
        <div className="cp-hint">
          {toOther && (
            <span className="cp-send">
              <b>{whoName} 님에게</b>
              <Seg value={send} onChange={setSend} options={[{ v: "assign", label: "바로 맡기기" }, { v: "request", label: "요청으로 보내기" }]} />
              <em>{asRequest ? "수락하면 그 사람의 업무가 됩니다" : "수락 없이 바로 담당이 됩니다"}</em>
            </span>
          )}
          {showHint && !due && !!text.trim() && (
            <span className="cp-due" aria-label="기한 추천">
              {DUE_OPTS(today).map((o) => (
                <button key={o.label} type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => setPick((x) => ({ ...x, due: o.v }))}>{o.label}</button>
              ))}
            </span>
          )}
          {showHint && !text.trim() && !toOther && <span className="cp-syn"><code>@이름</code> 담당 · <code>~내일</code> <code>~금</code> <code>~12/24</code> 마감 · <code>#목표</code>·<code>#카테고리</code></span>}
        </div>
      )}
      {toast}{detailNode}
    </div>
  );
}
