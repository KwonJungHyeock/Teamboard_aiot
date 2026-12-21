"use client";

// 업무일지 — 하루 한 줄 기록 + 월 히트맵 + 카테고리 분포 (DESIGN.md 5.4 · my-log.dc.html).
//   · 등록창: 한 줄 + Enter(조합 중 무시) · `#카테고리` · 「파일」(붙여넣기도) · 「날짜 · 분류」 카테고리/날짜/업무 (2026-12-17 아이콘 → 글)
//     카테고리를 안 고르면 「기타」. 이 달 가장 많이 쓴 것은 「추천」 칩으로 보여 주고 누르면 고른다(2026-12)
//   · 스트림: 날짜 머리(sticky) · 시간 · 점 · 내용 · 「완료」(내가 끝낸 업무 · 함께 맡은 업무, 자동) · 파일 칩
//     내 줄은 누르면 그 자리에서 고친다(내용 · 날짜). 「⋯」 → 고치기 · 지우기(5초 되돌리기)
//   · 오른쪽: 월 히트맵(누르면 그날만) · 카테고리 분포(누르면 그 카테고리만) · 이 달 정리 복사
// 기록은 쓴 사람과 팀장이 본다(2026-11). 팀장은 `?owner=사람` 으로 팀원 일지를 읽기만 한다.
//   · 「날짜 · 분류」 옵션의 「업무」로 기록을 업무에 건다 — 그 업무 드로어 「업무일지」에도 보인다. 걸린 줄에는 업무 칩.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { pickPeople, useMeta, useTasks } from "@/components/common/data";
import Combo from "@/components/common/Combo";
import { addDays, catColor, isEnter, todayKst, weekday } from "@/lib/core/rules";
import { blobSrc } from "@/lib/files/upload";
import { emitChanged, useFocusParam, usePop, useToast } from "@/components/common/ui";

interface FileRef { pathname: string; name: string; size: number; contentType: string }
interface Entry { id: number; loggedOn: string; body: string; categoryId: number | null; taskId: number | null; attachments: FileRef[]; createdAt: string }
interface Category { id: number; name: string; color: string; count: number }
interface Done { id: number; title: string; areaName: string; completedAt: string; loggedOn: string }
interface Row { key: string; id: number | null; day: string; time: string; text: string; cat: string; color: string; done: boolean; files: FileRef[]; sort: string; taskId: number | null }

const WK = ["일", "월", "화", "수", "목", "금", "토"];
const DATE_OPTS: [string, number][] = [["오늘", 0], ["어제", -1], ["그제", -2]];
const WEEKDAY = ["일", "월", "화", "수", "목", "금", "토"];
const EXT_TYPE: Record<string, string> = {
  hwp: "application/x-hwp", hwpx: "application/vnd.hancom.hwpx", pdf: "application/pdf", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  zip: "application/zip", txt: "text/plain", csv: "text/csv", md: "text/markdown", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif",
};
const typeOf = (f: File) => f.type || EXT_TYPE[(f.name.split(".").pop() ?? "").toLowerCase()] || "application/octet-stream";
const hhmm = (iso: string) => {
  const t = Date.parse(iso.replace(" ", "T").replace(/\+00(:00)?$/, "Z"));
  return Number.isNaN(t) ? "" : new Date(t + 9 * 3600 * 1000).toISOString().slice(11, 16);
};
const shiftMonth = (m: string, d: number) => {
  const [y, mo] = m.split("-").map(Number);
  const t = new Date(Date.UTC(y, mo - 1 + d, 1));
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, "0")}`;
};
/** 카테고리 색 — 팀 카테고리 이름이면 시안 색, 아니면 그 카테고리에 저장된 색 */
const colorOf = (name: string, own?: string) => (catColor(name) !== "var(--sub)" ? catColor(name) : own ?? "var(--sub)");

export default function LogView({ meId }: { meId: number }) {
  const today = todayKst();
  const router = useRouter();
  const sp = useSearchParams();
  const meta = useMeta();
  const ownerRaw = Number(sp.get("owner"));
  const owner = Number.isInteger(ownerRaw) && ownerRaw > 0 && ownerRaw !== meId ? ownerRaw : null;   // 팀장이 보는 팀원
  const readOnly = owner !== null;
  const lead = !!meta?.me.lead;
  const { tasks: allTasks } = useTasks();
  const myOpen = useMemo(() => (allTasks ?? []).filter((t) => t.parentTaskId === null && ["todo", "doing", "review", "hold"].includes(t.status)
    && (t.assigneeId === meId || (t.memberIds ?? []).includes(meId))), [allTasks, meId]);
  const [taskPick, setTaskPick] = useState<number | null>(null);
  const [taskNames, setTaskNames] = useState<Map<number, string>>(new Map());
  const [ownerName, setOwnerName] = useState<string | null>(null);
  const [month, setMonth] = useState(today.slice(0, 7));
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [cats, setCats] = useState<Category[]>([]);
  const [done, setDone] = useState<Done[]>([]);
  const [text, setText] = useState("");
  const [catPick, setCatPick] = useState<string | null>(null);
  const [logDay, setLogDay] = useState(today);
  const [editing, setEditing] = useState<{ id: number; text: string; day: string } | null>(null);
  const [rowMenu, setRowMenu] = useState<number | null>(null);
  const [file, setFile] = useState<{ name: string; ref?: FileRef; up: boolean } | null>(null);
  const [fDay, setFDay] = useState<string | null>(null);
  const [fCat, setFCat] = useState<string | null>(null);
  const [newId, setNewId] = useState<number | null>(null);
  const [pulse, setPulse] = useState<Record<string, number>>({});
  // 마감 주간에만 「N월 보고 쓰기」 — 아직 안 냈고 마감이 7일 안일 때(2026-12-18, 늘 있던 「내 월간 보고 →」 대신)
  const [dueRep, setDueRep] = useState<{ m: string; left: number } | null>(null);
  const [intro, setIntro] = useState(true);
  const [busy, setBusy] = useState(false);
  const [open, setOpen, popRef] = usePop<"opts">();
  const [toast, show] = useToast();
  const input = useRef<HTMLInputElement>(null);
  useFocusParam("1", input);

  const load = useCallback(async (m: string) => {
    const r = await fetch(`/api/ed/log?month=${m}${owner ? `&owner=${owner}` : ""}`, { cache: "no-store" }).catch(() => null);
    const d = r ? await r.json().catch(() => ({})) : {};
    if (!r?.ok) { show(d.error ?? "불러오지 못했습니다"); setEntries([]); return; }
    setEntries(d.entries); setCats(d.categories); setDone(d.done ?? []);
    setTaskNames(new Map(((d.tasks ?? []) as { id: number; title: string }[]).map((t) => [t.id, t.title])));
    setOwnerName(d.owner?.name ?? null);
  }, [show, owner]);
  useEffect(() => { void load(month); }, [month, load]);
  useEffect(() => { const t = setTimeout(() => setIntro(false), 1400); return () => clearTimeout(t); }, []);

  const catById = useMemo(() => new Map(cats.map((c) => [c.id, c])), [cats]);
  const rows: Row[] = useMemo(() => {
    const out: Row[] = [];
    for (const e of entries ?? []) {
      const c = e.categoryId ? catById.get(e.categoryId) : undefined;
      const name = c?.name ?? "기타";
      out.push({ key: `w${e.id}`, id: e.id, day: e.loggedOn, time: hhmm(e.createdAt), text: e.body || e.attachments[0]?.name || "", cat: name,
        color: colorOf(name, c?.color), done: false, files: e.attachments, sort: e.createdAt, taskId: e.taskId });
    }
    for (const t of done) {
      out.push({ key: `t${t.id}`, id: null, day: t.loggedOn, time: hhmm(t.completedAt), text: t.title, cat: t.areaName, color: colorOf(t.areaName), done: true, files: [], sort: t.completedAt, taskId: t.id });
    }
    return out;
  }, [entries, done, catById]);

  const shown = rows.filter((r) => (!fDay || r.day === fDay) && (!fCat || r.cat === fCat));
  const days = useMemo(() => {
    const m = new Map<string, Row[]>();
    for (const r of shown) m.set(r.day, [...(m.get(r.day) ?? []), r]);
    return Array.from(m.entries()).sort((a, b) => b[0].localeCompare(a[0]))
      .map(([d, xs]) => [d, xs.sort((a, b) => b.time.localeCompare(a.time) || b.sort.localeCompare(a.sort))] as const);
  }, [shown]);

  // 히트맵
  const [y, mo] = month.split("-").map(Number);
  const first = new Date(Date.UTC(y, mo - 1, 1)).getUTCDay();
  const dim = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  const countBy = useMemo(() => { const c: Record<string, number> = {}; rows.forEach((r) => { c[r.day] = (c[r.day] ?? 0) + 1; }); return c; }, [rows]);
  // 카테고리 분포 — 이름으로 묶는다(내 기록 카테고리 + 끝낸 업무의 영역)
  const catCount = useMemo(() => {
    const m = new Map<string, { label: string; color: string; count: number }>();
    for (const r of rows) { const x = m.get(r.cat) ?? { label: r.cat, color: r.color, count: 0 }; x.count++; m.set(r.cat, x); }
    return Array.from(m.values()).sort((a, b) => b.count - a.count);
  }, [rows]);

  // 등록창 — `#이름` 이 고른 카테고리보다 앞선다
  const tag = (text.match(/(^|\s)#(\S+)/) ?? [])[2] ?? null;
  const optCats = useMemo(() => {
    const names = new Map<string, string>();
    cats.forEach((c) => names.set(c.name, colorOf(c.name, c.color)));
    ["R&D", "플랫폼", "교육자료", "디자인", "연구소", "현장실습교육"].forEach((n) => { if (!names.has(n)) names.set(n, catColor(n)); });
    return Array.from(names.entries());
  }, [cats]);
  const tagMatch = tag ? optCats.find(([n]) => n === tag || n.startsWith(tag))?.[0] ?? tag : null;
  // 고른 것이 없으면 「기타」(분류 없음). 이 달 가장 많이 쓴 카테고리는 「추천」으로만 보여 준다 — 저절로 붙으면 엉뚱하게 쌓인다
  const topCat = useMemo(() => {
    const n = new Map<string, number>();
    (entries ?? []).forEach((e) => { const c = e.categoryId ? catById.get(e.categoryId)?.name : null; if (c) n.set(c, (n.get(c) ?? 0) + 1); });
    return Array.from(n.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  }, [entries, catById]);
  const effCat = tagMatch ?? catPick;
  const clean = text.replace(/(^|\s)#\S+/g, " ").replace(/\s+/g, " ").trim();
  const ready = (!!clean || !!file?.ref) && !file?.up && !busy;

  const upload = (f: File) => {
    const name = f.name || "붙여넣은 이미지";
    setFile({ name, up: true });
    const qs = new URLSearchParams({ kind: "worklog", id: String(meId), name });
    fetch(`/api/blob/upload?${qs}`, { method: "POST", headers: { "content-type": typeOf(f) }, body: f })
      .then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.error ?? "올리지 못했습니다");
        setFile({ name, up: false, ref: { pathname: d.pathname, name: d.name ?? name, size: d.size ?? f.size, contentType: d.contentType ?? typeOf(f) } });
      })
      .catch((e: Error) => { setFile(null); show(e.message); });
  };

  const add = async () => {
    if (!ready) return;
    setBusy(true);
    const existing = effCat ? cats.find((c) => c.name === effCat) : undefined;
    const body = existing || !effCat ? clean : `${clean} #${effCat}`;
    const loggedOn = logDay;
    const r = await fetch("/api/worklog", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ body, categoryId: existing?.id ?? null, loggedOn, attachments: file?.ref ? [file.ref] : [], taskId: taskPick }),
    }).catch(() => null);
    const d = r ? await r.json().catch(() => ({})) : {};
    setBusy(false);
    if (!r?.ok) { show(d.error ?? "기록하지 못했습니다"); return; }
    setText(""); setFile(null); setLogDay(today); setOpen(null); setTaskPick(null);
    setNewId(d.entry.id);
    setPulse((p) => ({ ...p, [d.entry.loggedOn]: (p[d.entry.loggedOn] ?? 0) + 1 }));
    emitChanged({ kind: "log" });
    if (d.entry.loggedOn.slice(0, 7) !== month) setMonth(d.entry.loggedOn.slice(0, 7)); else await load(month);
    input.current?.focus();
  };

  /** 지우기 — 바로 숨기고 5초 동안 「되돌리기」. 서버도 숨기기만 한다(되살리기 PATCH { restore }) */
  const remove = async (id: number) => {
    setRowMenu(null);
    const r = await fetch(`/api/worklog/${id}`, { method: "DELETE" }).catch(() => null);
    if (!r?.ok) { show("지우지 못했습니다"); return; }
    setEntries((es) => (es ?? []).filter((e) => e.id !== id));
    emitChanged({ kind: "log" });
    show("기록을 지웠습니다", { label: "되돌리기", run: () => void (async () => {
      const u = await fetch(`/api/worklog/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ restore: true }) }).catch(() => null);
      if (!u?.ok) { show("되살리지 못했습니다"); return; }
      emitChanged({ kind: "log" });
      await load(month);
    })() });
  };

  /** 그 자리에서 고치기 — 내용(`#카테고리` 도 읽는다) · 날짜 */
  const saveEdit = async () => {
    const ed = editing;
    if (!ed) return;
    const cur = entries?.find((e) => e.id === ed.id);
    const body = ed.text.trim();
    if (!cur || (body === cur.body && ed.day === cur.loggedOn)) { setEditing(null); return; }
    if (!body) { show("내용이 비었습니다 — 지우려면 「⋯ → 지우기」"); return; }
    const r = await fetch(`/api/worklog/${ed.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...(body !== cur.body ? { body } : {}), ...(ed.day !== cur.loggedOn ? { loggedOn: ed.day } : {}) }) }).catch(() => null);
    const d = r ? await r.json().catch(() => ({})) : {};
    if (!r?.ok) { show(d.error ?? "고치지 못했습니다"); return; }
    setEditing(null);
    emitChanged({ kind: "log" });
    if (ed.day !== cur.loggedOn) show(`${Number(ed.day.slice(5, 7))}월 ${Number(ed.day.slice(8))}일로 옮겼습니다`);
    await load(month);
  };

  useEffect(() => {
    if (readOnly) return;
    const [y, m] = today.slice(0, 7).split("-").map(Number);
    const p = new Date(Date.UTC(y, m - 2, 1));
    const cand = Number(today.slice(8)) <= 15 ? `${p.getUTCFullYear()}-${String(p.getUTCMonth() + 1).padStart(2, "0")}` : today.slice(0, 7);
    void fetch(`/api/monthly?m=${cand}`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((d) => {
      if (!d?.due?.date || d.mine?.status === "submitted") return setDueRep(null);
      const left = Math.round((Date.parse(`${d.due.date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 864e5);
      setDueRep(left >= 0 && left <= 7 ? { m: cand, left } : null);
    }).catch(() => setDueRep(null));
  }, [readOnly, today]);

  const isCur = month === today.slice(0, 7);
  const dateLabel = DATE_OPTS.find(([, v]) => addDays(today, v) === logDay)?.[0] ?? `${Number(logDay.slice(5, 7))}월 ${Number(logDay.slice(8))}일(${WEEKDAY[weekday(logDay)]})`;

  return (
    <div className="log-page">
      <div className="log-head">
        <div className="l">
          <h1 className="ed-h1">{readOnly ? `${ownerName ?? ""} 업무일지` : "업무일지"}</h1>
          <div className="log-mon">
            <button type="button" onClick={() => { setMonth(shiftMonth(month, -1)); setFDay(null); }} aria-label="이전 달">‹</button>
            <span className="tn">{y}년 {mo}월</span>
            <button type="button" onClick={() => { setMonth(shiftMonth(month, 1)); setFDay(null); }} aria-label="다음 달">›</button>
          </div>
        </div>
        <div className="l">
          {lead && meta && (
            <select className="ed-input log-who" value={owner ?? meId} aria-label="누구의 업무일지"
                    onChange={(e) => { const v = Number(e.target.value); router.push(v === meId ? "/v3/log" : `/v3/log?owner=${v}`); }}>
              {pickPeople(meta, [owner ?? meId]).map((p) => <option key={p.id} value={p.id}>{p.id === meId ? `내 일지 · ${p.name}` : `${p.name} 일지`}</option>)}
            </select>
          )}
          {readOnly ? <Link href={`/v3/people/${owner}`} className="log-rep">성과 카드 →</Link>
            : dueRep && <Link href={`/v3/report?m=${dueRep.m}`} className="log-rep due">{Number(dueRep.m.slice(5))}월 보고 쓰기<small className="tn">{dueRep.left === 0 ? "오늘 마감" : `D-${dueRep.left}`}</small></Link>}
        </div>
      </div>
      {readOnly ? <div className="log-note">보기 전용 — {ownerName} 님의 기록입니다</div>
        : !lead && <div className="log-note">업무일지는 나와 팀장이 봅니다</div>}

      {!readOnly && <div className="log-comp" ref={popRef}>
        <span className="plus">+</span>
        <input ref={input} value={text} onChange={(e) => setText(e.target.value)} placeholder="오늘 한 일 한 줄 · Enter" aria-label="오늘 한 일"
               onKeyDown={(e) => { if (isEnter(e)) { e.preventDefault(); void add(); } }}
               onPaste={(e) => { const f = e.clipboardData?.files?.[0]; if (f) { e.preventDefault(); upload(f); } }} />
        <div className="toks">
          {effCat ? <span className={`tkn${tagMatch ? " acc" : ""}`}><i style={{ background: optCats.find(([n]) => n === effCat)?.[1] ?? "var(--sub)" }} />{effCat}
            {catPick && !tagMatch && <button type="button" onClick={() => setCatPick(null)} aria-label="카테고리 빼기">✕</button>}</span>
            : topCat && <button type="button" className="tkn sug" onClick={() => setCatPick(topCat)} title="누르면 이 카테고리로 기록합니다. 안 고르면 「기타」">추천 · {topCat}</button>}
          {logDay !== today && <span className="tkn amb">{dateLabel}<button type="button" onClick={() => setLogDay(today)} aria-label="날짜 오늘로">✕</button></span>}
          {taskPick && <span className="tkn acc">업무 · {myOpen.find((t) => t.id === taskPick)?.title.slice(0, 16) ?? ""}<button type="button" onClick={() => setTaskPick(null)} aria-label="업무 빼기">✕</button></span>}
          {file && <span className="tkn">⌁ {file.up ? "올리는 중" : file.name}<button type="button" onClick={() => setFile(null)} aria-label="파일 빼기">✕</button></span>}
        </div>
        <label className="ico lb" title="파일 붙이기 (붙여넣기도 됩니다)">파일<input type="file" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f); e.target.value = ""; }} /></label>
        <div className="ed-rel">
          <button type="button" className={`ico lb${open === "opts" ? " on" : ""}`} title="날짜 · 카테고리 · 업무 정하기" aria-expanded={open === "opts"} onClick={() => setOpen(open === "opts" ? null : "opts")}>날짜 · 분류</button>
          {open === "opts" && (
            <div className="ed-optpop log-opts" style={{ width: 340 }}>
              <div className="og"><span>카테고리</span><div>
                {optCats.map(([n, col]) => (
                  <button key={n} type="button" className={effCat === n ? "on" : undefined} onClick={() => setCatPick(catPick === n ? null : n)}><i style={{ background: col }} />{n}</button>
                ))}
              </div></div>
              <div className="og"><span>업무 <small>(이 기록이 어느 업무의 일인가)</small></span>
                <Combo label="업무" value={taskPick} options={myOpen.map((t) => ({ id: t.id, label: t.title }))} none="연결 안 함" onPick={setTaskPick} />
              </div>
              <div className="og"><span>날짜</span><div>
                {DATE_OPTS.map(([l, v]) => <button key={l} type="button" className={logDay === addDays(today, v) ? "on" : undefined} onClick={() => setLogDay(addDays(today, v))}>{l}</button>)}
                <input type="date" className="ed-input log-date" value={logDay} max={today} aria-label="기록할 날짜"
                       onChange={(e) => { if (/^\d{4}-\d{2}-\d{2}$/.test(e.target.value)) setLogDay(e.target.value); }} />
              </div></div>
            </div>
          )}
        </div>
        <button type="button" className={`go${ready ? "" : " off"}`} onClick={() => void add()} disabled={!ready}>기록</button>
      </div>}

      <div className="log-grid">
        <section className="log-stream">
          {(fDay || fCat) && (
            <div className="log-filt">
              {fDay && <button type="button" onClick={() => setFDay(null)}>{mo}월 {Number(fDay.slice(8))}일<span>✕</span></button>}
              {fCat && <button type="button" onClick={() => setFCat(null)}>{fCat}<span>✕</span></button>}
            </div>
          )}
          <div className="log-scroll ed-scroll">
            {entries === null ? null : days.length === 0 ? (
              <div className="log-empty"><b>{fDay || fCat ? "고른 조건에 기록 없음" : "이 달 기록 없음"}</b>{!readOnly && !fDay && !fCat && <span title="끝낸 업무는 저절로 들어옵니다">위 칸에 한 줄 · Enter</span>}</div>
            ) : days.map(([d, items], gi) => {
              const isToday = d === today;
              return (
                <div key={d} className={intro ? "log-day in" : "log-day"} style={intro ? { animationDelay: `${(0.15 + gi * 0.05).toFixed(2)}s` } : undefined}>
                  <div className="log-dh"><span className={isToday ? "t" : undefined}>{Number(d.slice(8))}일({isToday ? "오늘" : WK[weekday(d)]})</span><small className="tn">{items.length}줄</small></div>
                  <div className="log-rows">
                    <i className="rail" />
                    {items.map((e) => editing && e.id === editing.id ? (
                      <div key={e.key} className="log-row ed">
                        <span className="tm tn">{e.time}</span>
                        <span className="pt" style={{ background: e.color }} />
                        <div className="tx">
                          <input className="ed-input" value={editing.text} autoFocus aria-label="기록 고치기" maxLength={2000}
                                 onChange={(ev) => setEditing({ ...editing, text: ev.target.value })}
                                 onKeyDown={(ev) => { if (isEnter(ev)) { ev.preventDefault(); void saveEdit(); } if (ev.key === "Escape") setEditing(null); }} />
                          <input type="date" className="ed-input log-date" value={editing.day} max={today} aria-label="날짜"
                                 onChange={(ev) => { if (/^\d{4}-\d{2}-\d{2}$/.test(ev.target.value)) setEditing({ ...editing, day: ev.target.value }); }} />
                        </div>
                        <span className="acts">
                          <button type="button" className="ed-btn sm pri" onClick={() => void saveEdit()}>저장</button>
                          <button type="button" className="ed-btn sm gh" onClick={() => setEditing(null)}>취소</button>
                        </span>
                      </div>
                    ) : (
                      <div key={e.key} className={`log-row${e.id === newId ? " nw" : ""}${rowMenu !== null && rowMenu === e.id ? " mn" : ""}`}>
                        <span className="tm tn">{e.time}</span>
                        <span className="pt" style={{ background: e.color }} />
                        <div className="tx">
                          {e.id !== null && !readOnly
                            ? <button type="button" className="txb" title="눌러서 고치기" onClick={() => { setRowMenu(null); setEditing({ id: e.id!, text: entries?.find((x) => x.id === e.id)?.body ?? e.text, day: e.day }); }}>{e.text}</button>
                            : <span>{e.text}</span>}
                          {e.done && <em className="dn">완료</em>}
                          {!e.done && e.taskId && <button type="button" className="tk" onClick={() => router.push(`?${new URLSearchParams({ ...(owner ? { owner: String(owner) } : {}), task: String(e.taskId) })}`, { scroll: false })}
                                                         title={taskNames.get(e.taskId) ?? "업무"}>↗ {(taskNames.get(e.taskId) ?? "업무").slice(0, 18)}</button>}
                          {e.files.map((f) => <a key={f.pathname} className="fl" href={blobSrc(f.pathname)} target="_blank" rel="noreferrer">⌁ {f.name}</a>)}
                        </div>
                        {rowMenu !== null && rowMenu === e.id ? (
                          <span className="acts">
                            <button type="button" className="ed-btn sm gh" onClick={() => { setRowMenu(null); setEditing({ id: e.id!, text: entries?.find((x) => x.id === e.id)?.body ?? e.text, day: e.day }); }}>고치기</button>
                            <button type="button" className="ed-btn sm gh red" onClick={() => void remove(e.id!)}>지우기</button>
                          </span>
                        ) : <span className="ct">{e.cat}</span>}
                        {e.id !== null && !readOnly && <button type="button" className="rm" onClick={() => setRowMenu(rowMenu === e.id ? null : e.id)} aria-label="기록 고치기 · 지우기" aria-expanded={rowMenu === e.id}>⋯</button>}
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <aside className="log-side ed-scroll">
          <section className="log-card q1">
            <div className="log-ch"><b>{mo}월</b><small className="tn">{rows.length}줄 · {Object.keys(countBy).length}일</small></div>
            <div className="log-heat">
              {WK.map((w) => <span key={w} className="wh">{w}</span>)}
              {Array.from({ length: first }, (_, i) => <span key={`b${i}`} />)}
              {Array.from({ length: dim }, (_, k) => {
                const dd = k + 1;
                const iso = `${month}-${String(dd).padStart(2, "0")}`;
                const c = countBy[iso] ?? 0;
                const lvl = c === 0 ? 0 : c === 1 ? 22 : c === 2 ? 38 : 58;
                const isToday = isCur && iso === today;
                const future = iso > today;
                const anim = pulse[iso] ? `cell${pulse[iso] % 2 ? "A" : "B"} .5s var(--ease)` : intro ? `cellIn .35s var(--ease) ${(0.2 + k * 0.012).toFixed(3)}s backwards` : undefined;
                return (
                  <button key={iso} type="button" title={c ? `${dd}일 · ${c}줄` : undefined} className={`hc${c ? " has" : ""}`}
                          onClick={() => { if (c) setFDay(fDay === iso ? null : iso); }}
                          style={{
                            background: lvl ? `color-mix(in oklch, var(--accent) ${lvl}%, var(--panel2))` : "var(--panel2)",
                            color: lvl >= 38 ? "#fff" : isToday ? "var(--accent)" : "var(--sub)",
                            boxShadow: fDay === iso ? "inset 0 0 0 2px var(--ink)" : isToday ? "inset 0 0 0 1.5px var(--accent)" : "none",
                            opacity: future ? 0.45 : 1, animation: anim,
                          }}>{dd}</button>
                );
              })}
            </div>
          </section>

          {catCount.length > 0 && <section className="log-card q2 cat">
            <b className="t">카테고리</b>
            <div className="log-bar">{catCount.map((c) => <span key={c.label} style={{ flexGrow: c.count, background: c.color }} />)}</div>
            <div className="log-cats">
              {catCount.map((c) => (
                <button key={c.label} type="button" className={fCat === c.label ? "on" : undefined} onClick={() => setFCat(fCat === c.label ? null : c.label)}>
                  <i style={{ background: c.color }} /><span>{c.label}</span><b className="tn">{c.count}</b>
                </button>
              ))}
            </div>
          </section>}

        </aside>
      </div>
      {toast}
    </div>
  );
}
