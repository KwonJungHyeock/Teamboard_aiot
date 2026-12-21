"use client";

// 고객 응대 (/v3/consult, 0052) — 「연락할 회원」(옛 요약의 팀 미션 · 연락 목록, components/insight/outreach.tsx) + 「상담 기록」.
//   상담 기록: 들어온 상담을 쌓고, 담당 · 상태 · 다음 연락일로 끝까지 챙긴다.
//   등록: 「학원 / 010-… / 상담 내용 / 요청 사항」 한 줄을 붙여 넣으면 칸이 채워진다
//   상세: 오른쪽 서랍(업무 상세와 같은 방식) — 칸 고치기 · 연락 기록 · 업무로 등록 · 지우기(소프트)
//   엑셀: 지금 거른 목록 그대로 내려받기
//   「내 담당」: 내가 맡은 것만(?mine=1 — 다음 연락 알림이 이 주소로 연다) · 휴대폰에서도 담당이 보인다
//   업무로 등록은 한 번만 — 등록돼 있으면 「업무 #n 열기」. 연락 기록의 「업무 #n」은 누르면 업무가 열린다
import { FlowSpineLive } from "./flow-spine";
import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { todayKst, md } from "@/lib/core/rules";
import { CONSULT_CHANNELS, CONSULT_KINDS, CONSULT_STATUSES, consultStatusLabel, parseConsultLine, type ConsultStatus } from "@/lib/insight/consult-words";
import { downloadXlsx } from "@/lib/files/xlsx";
import { createTask, pickPeople, useMeta } from "@/components/common/data";
import { DateIn } from "@/components/work/AddModal";
import { api, Drawer, emitChanged, Modal, Seg, useOnChanged, useToast } from "@/components/common/ui";
import { MinutePick, Outreach } from "./outreach";

export interface Consult {
  id: number; receivedOn: string; kind: string; customer: string; contact: string; channel: string; body: string; request: string;
  status: string; ownerId: number | null; ownerName: string | null; nextOn: string | null;
  createdById: number | null; createdByName: string | null; createdAt: string; updatedAt: string; notes: number;
  taskId?: number | null;
}
interface Note { id: number; authorName: string; body: string; at: string; minutes?: number | null }
type Filter = "all" | ConsultStatus;
type View = "reach" | "log";
const VIEW_KEY = "cs:view";

const kstTime = (pg: string) => { const s = new Date(Date.parse(pg.replace(" ", "T").replace(/([+-]\d\d)$/, "$1:00")) + 9 * 3600e3).toISOString(); return `${s.slice(5, 7)}.${s.slice(8, 10)} ${s.slice(11, 16)}`; };
const who = (c: Consult) => [c.kind, c.customer].filter(Boolean).join(" ") || "고객";
/** 연락 기록 글 — 「업무 #12」를 업무 열기 링크로 */
function NoteText({ body, path }: { body: string; path: string }) {
  const parts = body.split(/(업무\s?#\d+)/g);
  return <>{parts.map((x, i) => {
    const m = /^업무\s?#(\d+)$/.exec(x);
    return m ? <Link key={i} href={`${path}?task=${m[1]}`} scroll={false} className="cs-tlink">{x}</Link> : <Fragment key={i}>{x}</Fragment>;
  })}</>;
}

export default function Consults() {
  const router = useRouter();
  const path = usePathname();
  const sp = useSearchParams();
  const [data, setData] = useState<{ consults: Consult[]; me: { id: number; lead: boolean } } | null>(null);
  const [err, setErr] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [mine, setMine] = useState(false);
  const [q, setQ] = useState("");
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState<number | null>(null);
  const [view, setViewRaw] = useState<View>("reach");
  const setView = (x: View) => { setViewRaw(x); try { localStorage.setItem(VIEW_KEY, x); } catch { /* 저장소 없음 */ } };
  useEffect(() => { try { if (localStorage.getItem(VIEW_KEY) === "log" && !window.location.hash.startsWith("#act")) setViewRaw("log"); } catch { /* 저장소 없음 */ } }, []);
  const [toast, show] = useToast();
  const today = todayKst();

  const load = useCallback(async () => {
    try { setData(await api("/api/ed/consults")); } catch (e) { setErr(e instanceof Error ? e.message : "불러오지 못했습니다"); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  useOnChanged(() => { void load(); });
  useEffect(() => {
    const id = Number(sp.get("c")); const m = sp.get("mine") === "1";
    if (m) setMine(true);
    if (Number.isInteger(id) && id > 0) setOpen(id);
    // 상담 알림 · 「내 담당」 주소로 오면 상담 기록으로
    if ((Number.isInteger(id) && id > 0) || m || sp.get("v") === "log") setViewRaw("log");
    if ((Number.isInteger(id) && id > 0) || m) router.replace(path, { scroll: false });
  }, [sp, path, router]);

  const everyone = data?.consults ?? [];
  const myId = data?.me.id ?? 0;
  const mineN = everyone.filter((c) => c.ownerId === myId && c.status !== "done").length;
  const all = useMemo(() => (mine ? everyone.filter((c) => c.ownerId === myId) : everyone), [everyone, mine, myId]);
  const count = (f: Filter) => (f === "all" ? all.length : all.filter((c) => c.status === f).length);
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const shown = useMemo(() => all.filter((c) => (filter === "all" || c.status === filter)
    && words.every((w) => `${c.kind} ${c.customer} ${c.contact} ${c.channel} ${c.body} ${c.request} ${c.ownerName ?? ""}`.toLowerCase().includes(w))), [all, filter, q]); // eslint-disable-line react-hooks/exhaustive-deps
  const month = today.slice(0, 7);
  const thisMonth = all.filter((c) => c.receivedOn.startsWith(month)).length;
  const noOwner = all.filter((c) => !c.ownerId && c.status !== "done").length;
  const due = all.filter((c) => c.nextOn && c.nextOn <= today && c.status !== "done").length;

  const exportXlsx = async () => {
    // 내려받기도 접속기록에 남긴다 — 기록 못 하면 내려받지 않는다
    try { await api("/api/ed/platform/access", { method: "POST", body: { what: "consult_export", n: shown.length } }); }
    catch (e) { show(e instanceof Error ? e.message : "기록하지 못해 내려받지 않았습니다"); return; }
    const rows = [["접수일", "구분", "고객", "연락처", "경로", "상담 내용", "요청 사항", "상태", "담당", "다음 연락일", "연락 기록", "등록"],
      ...shown.map((c) => [c.receivedOn, c.kind, c.customer, c.contact, c.channel, c.body, c.request, consultStatusLabel(c.status), c.ownerName ?? "", c.nextOn ?? "", c.notes, c.createdByName ?? ""])];
    downloadXlsx(`고객상담_${today}`, [{ name: "고객상담", rows, widths: [11, 7, 16, 15, 9, 48, 36, 7, 9, 11, 8, 9] }]);
  };

  const top = (
    <div className="cs-top">
      <h1 className="ed-h1">고객 응대</h1>
      <Seg<View> value={view} onChange={setView} options={[{ v: "reach", label: "연락할 회원" }, { v: "log", label: "상담 기록", n: data ? everyone.filter((c) => c.status !== "done").length : undefined }]} />
    </div>
  );
  if (view === "reach") return <div className="ed-page cs pf lin">{top}<Outreach /></div>;
  if (err) return <div className="ed-page cs lin">{top}<div className="ed-err">{err}</div></div>;

  return (
    <div className="ed-page cs lin">
      {top}
      <FlowSpineLive active={["signup", "pass", "paid"]} leaks label="상담이 이어지는 흐름" onNode={(k) => {
        if (!["new", "unstarted", "expiring", "idle_paid"].includes(k)) return false;
        setView("reach"); setTimeout(() => document.getElementById(`act-${k}`)?.scrollIntoView({ block: "start" }), 700); return true;
      }} />
      <div className="cs-head">
        <Seg value={filter} onChange={setFilter}
             options={[{ v: "all" as Filter, label: "전체", n: count("all") }, ...CONSULT_STATUSES.map((s) => ({ v: s.key as Filter, label: s.label, n: count(s.key) }))]} />
        <button type="button" className={`cs-mine${mine ? " on" : ""}`} aria-pressed={mine} onClick={() => setMine((x) => !x)}
                title="내가 담당인 상담만">내 담당{mineN > 0 && <i>{mineN}</i>}</button>
        <span className="cs-sp" />
        <input className="ed-input cs-q" value={q} onChange={(e) => setQ(e.target.value)} placeholder="고객 · 연락처 · 내용 찾기" aria-label="찾기" />
        <button type="button" className="ed-btn sm" onClick={() => void exportXlsx()} disabled={!shown.length}>엑셀</button>
        <button type="button" className="ed-btn pri" onClick={() => setAdding(true)}>+ 상담 등록</button>
      </div>
      {data && (
        <div className="cs-sum">
          <span>이번 달 <b>{thisMonth}</b>건</span>
          <span className={noOwner ? "warn" : undefined}>담당 없음 <b>{noOwner}</b></span>
          <span className={due ? "warn" : undefined}>다음 연락 오늘까지 <b>{due}</b></span>
        </div>
      )}

      {!data ? <div className="ed-empty">불러오는 중</div> : (
        <section className="cs-list" aria-label="상담 목록">
          <div className="cs-row hd" aria-hidden="true">
            <span>접수</span><span>고객</span><span>상담 내용 · 요청</span><span>담당</span><span>상태</span><span>다음 연락</span>
          </div>
          {shown.map((c) => {
            const late = c.nextOn && c.nextOn <= today && c.status !== "done";
            return (
              <button key={c.id} type="button" className={`cs-row${open === c.id ? " on" : ""}`} onClick={() => setOpen(c.id)}>
                <span className="d">{md(c.receivedOn)}{c.channel && <small>{c.channel}</small>}</span>
                <span className="w"><b>{who(c)}</b>{c.contact && <small>{c.contact}</small>}</span>
                <span className="b"><span className="t">{c.body || c.request}</span>{c.body && c.request && <small>요청 · {c.request}</small>}</span>
                <span className={`o${c.ownerName ? "" : " none"}`}>{c.ownerName ?? "담당 없음"}</span>
                <span className={`s ${c.status}`}>{consultStatusLabel(c.status)}{c.notes > 0 && <small>기록 {c.notes}</small>}</span>
                <span className={`n${late ? " late" : ""}`}>{c.nextOn ? md(c.nextOn) : "—"}</span>
              </button>
            );
          })}
          {shown.length === 0 && (
            <div className="cs-empty">{all.length ? "찾는 상담이 없습니다" : mine ? "내가 담당인 상담이 없습니다. 「내 담당」을 다시 누르면 전체가 보입니다." : "아직 등록한 상담이 없습니다. 「+ 상담 등록」에서 한 줄을 붙여 넣어 보세요."}</div>
          )}
        </section>
      )}

      {adding && <Compose onClose={() => setAdding(false)} onDone={(id) => { setAdding(false); void load(); emitChanged(); show("상담을 등록했습니다"); setOpen(id); }} />}
      {open !== null && data && <Detail key={open} id={open} me={data.me} onClose={() => setOpen(null)} onChanged={() => void load()} />}
      {toast}
    </div>
  );
}

/** 등록 창 — 한 줄 붙여넣기로 칸을 채우고, 칸에서 바로잡는다 */
function Compose({ onClose, onDone }: { onClose: () => void; onDone: (id: number) => void }) {
  const meta = useMeta();
  const [line, setLine] = useState("");
  const [f, setF] = useState({ receivedOn: todayKst(), kind: "", customer: "", contact: "", channel: "전화", body: "", request: "", ownerId: "" as number | "", nextOn: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const put = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  const fill = (raw: string) => {
    if (!raw.trim()) return;
    const p = parseConsultLine(raw);
    put({ kind: p.kind || f.kind, customer: p.customer || f.customer, contact: p.contact || f.contact, body: p.body || f.body, request: p.request || f.request });
  };
  const ok = !!(f.body.trim() || f.request.trim()) && !busy;
  const save = async () => {
    if (!ok) return;
    setBusy(true); setErr("");
    try {
      const { id } = await api<{ id: number }>("/api/ed/consults", { method: "POST", body: { ...f, ownerId: f.ownerId || null, nextOn: f.nextOn || null } });
      onDone(id);
    } catch (e) { setErr(e instanceof Error ? e.message : "등록하지 못했습니다"); setBusy(false); }
  };
  return (
    <Modal onClose={onClose} label="상담 등록" width={600}>
      <div className="am-h"><b className="cs-mt">상담 등록</b><span style={{ flex: 1 }} /><button type="button" className="ed-x" onClick={onClose} aria-label="닫기">✕</button></div>
      <div className="am-b">
        <div className="am-f">
          <span>한 줄로 붙여넣기 <small>「/」로 나누면 칸이 채워집니다</small></span>
          <textarea className="ed-input cs-line" rows={2} value={line} aria-label="한 줄로 붙여넣기" autoFocus
                    placeholder="학원 / 010-0000-0000 / 상담 내용 / 요청 사항"
                    onChange={(e) => setLine(e.target.value)} onBlur={() => fill(line)}
                    onPaste={(e) => { const t = e.clipboardData.getData("text"); setTimeout(() => fill(t), 0); }} />
        </div>
        <div className="cs-grid">
          <label className="am-f"><span>접수일</span><DateIn label="접수일" value={f.receivedOn} onChange={(v) => put({ receivedOn: v })} /></label>
          <label className="am-f"><span>구분</span>
            <select className="ed-input" value={f.kind} onChange={(e) => put({ kind: e.target.value })}>
              <option value="">고르기</option>{CONSULT_KINDS.map((k) => <option key={k}>{k}</option>)}
            </select></label>
          <label className="am-f"><span>경로</span>
            <select className="ed-input" value={f.channel} onChange={(e) => put({ channel: e.target.value })}>
              <option value="">고르기</option>{CONSULT_CHANNELS.map((k) => <option key={k}>{k}</option>)}
            </select></label>
          <label className="am-f"><span>고객 이름 · 기관</span><input className="ed-input" value={f.customer} maxLength={100} onChange={(e) => put({ customer: e.target.value })} /></label>
          <label className="am-f cs-wide"><span>연락처</span><input className="ed-input" value={f.contact} maxLength={100} placeholder="010-0000-0000 · 이메일" onChange={(e) => put({ contact: e.target.value })} /></label>
        </div>
        <label className="am-f"><span>상담 내용</span><textarea className="ed-input" rows={3} value={f.body} maxLength={4000} onChange={(e) => put({ body: e.target.value })} /></label>
        <label className="am-f"><span>요청 사항</span><textarea className="ed-input" rows={2} value={f.request} maxLength={2000} onChange={(e) => put({ request: e.target.value })} /></label>
        <div className="am-grid">
          <label className="am-f"><span>담당</span>
            <select className="ed-input" value={f.ownerId} onChange={(e) => put({ ownerId: e.target.value ? Number(e.target.value) : "" })}>
              <option value="">나중에 정하기</option>{pickPeople(meta, [f.ownerId === "" ? null : f.ownerId]).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select></label>
          <label className="am-f"><span>다음 연락일 <small>선택</small></span><DateIn label="다음 연락일" value={f.nextOn} min={todayKst()} onChange={(v) => put({ nextOn: v })} /></label>
        </div>
        {err && <div className="ed-err">{err}</div>}
      </div>
      <div className="am-foot"><span style={{ flex: 1 }} />
        <button type="button" className="ed-btn sm" onClick={onClose}>취소</button>
        <button type="button" className="ed-btn sm pri" disabled={!ok} onClick={() => void save()}>{busy ? "등록 중…" : "등록"}</button>
      </div>
    </Modal>
  );
}

/** 상세 서랍 — 칸은 고치면 바로 저장(입력칸은 벗어날 때) */
function Detail({ id, me, onClose, onChanged }: { id: number; me: { id: number; lead: boolean }; onClose: () => void; onChanged: () => void }) {
  const meta = useMeta();
  const router = useRouter();
  const path = usePathname();
  const [busy, setBusy] = useState(false);
  const [d, setD] = useState<{ consult: Consult; notes: Note[] } | null>(null);
  const [form, setForm] = useState<Consult | null>(null);
  const [note, setNote] = useState("");
  const [noteMin, setNoteMin] = useState("");
  const [err, setErr] = useState("");
  const [toast, show] = useToast();
  const load = useCallback(async () => {
    try { const x = await api<{ consult: Consult; notes: Note[] }>(`/api/ed/consults/${id}`); setD(x); setForm(x.consult); }
    catch (e) { setErr(e instanceof Error ? e.message : "불러오지 못했습니다"); }
  }, [id]);
  useEffect(() => { void load(); }, [load]);

  if (err) return <Drawer onClose={onClose} label="상담"><div className="dh"><div className="ed-err" style={{ flex: 1 }}>{err}</div><button type="button" className="ed-x" onClick={onClose}>✕</button></div></Drawer>;
  if (!d || !form) return <Drawer onClose={onClose} label="상담"><div className="dh"><div className="ed-empty" style={{ flex: 1 }}>불러오는 중</div><button type="button" className="ed-x" onClick={onClose}>✕</button></div></Drawer>;
  const c = d.consult;
  // 예전에 등록한 상담(task_id 없음)은 연락 기록의 「업무 #n 로 등록」으로 알아본다
  const legacy = d.notes.map((n) => /^업무 #(\d+) 로 등록$/.exec(n.body)).find(Boolean);
  const linked = c.taskId ?? (legacy ? Number(legacy[1]) : null);

  const patch = async (body: Record<string, unknown>, msg?: string) => {
    try { await api(`/api/ed/consults/${id}`, { method: "PATCH", body }); if (msg) show(msg); await load(); onChanged(); }
    catch (e) { show(e instanceof Error ? e.message : "저장하지 못했습니다"); setForm(c); }
  };
  const blur = (k: "kind" | "customer" | "contact" | "channel" | "body" | "request") => {
    if ((form[k] ?? "") !== (c[k] ?? "")) void patch({ [k]: form[k] });
  };
  const addNote = async () => {
    const b = note.trim(); if (!b) return;
    try { await api(`/api/ed/consults/${id}/notes`, { method: "POST", body: { body: b, minutes: noteMin === "" ? null : Number(noteMin) } }); setNote(""); setNoteMin(""); await load(); onChanged(); }
    catch (e) { show(e instanceof Error ? e.message : "남기지 못했습니다"); }
  };
  const openTask = (tid: number) => router.push(`${path}?task=${tid}`, { scroll: false });
  // 한 상담에 업무는 하나 — 등록돼 있으면 연다. 두 번 누르거나 동시에 눌러도 하나만 남게 서버에 먼저 묻는다
  const toTask = async () => {
    if (busy) return;
    if (linked) { openTask(linked); return; }
    setBusy(true);
    try {
      const fresh = await api<{ consult: Consult }>(`/api/ed/consults/${id}`);
      if (fresh.consult.taskId) { await load(); openTask(fresh.consult.taskId); return; }
      const title = `[상담] ${who(c)}: ${(c.request || c.body).replace(/\s+/g, " ").slice(0, 60)}`;
      const { id: tid } = await createTask({ title, assigneeId: c.ownerId ?? me.id, dueDate: c.nextOn, status: "todo",
        description: [`고객상담 #${c.id} · 접수 ${c.receivedOn}`, `${who(c)}${c.contact ? ` · ${c.contact}` : ""}`, c.body && `상담 내용: ${c.body}`, c.request && `요청 사항: ${c.request}`].filter(Boolean).join("\n") });
      const r = await fetch(`/api/ed/consults/${id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ taskId: tid }) });
      if (r.status === 409) {
        const j = await r.json().catch(() => ({}));
        await load(); onChanged();
        show(`이미 업무 #${j.taskId ?? "?"} 로 등록돼 있습니다`, j.taskId ? { label: "열기", run: () => openTask(j.taskId) } : undefined);
        return;
      }
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? "업무와 잇지 못했습니다");
      await api(`/api/ed/consults/${id}/notes`, { method: "POST", body: { body: `업무 #${tid} 로 등록` } }).catch(() => {});
      await load(); onChanged(); emitChanged();
      show(`업무 #${tid} 로 등록했습니다`, { label: "열기", run: () => openTask(tid) });
    } catch (e) { show(e instanceof Error ? e.message : "업무로 등록하지 못했습니다"); }
    finally { setBusy(false); }
  };
  const remove = async () => {
    if (!window.confirm("이 상담을 지울까요? 목록에서 빠집니다.")) return;
    try { await api(`/api/ed/consults/${id}`, { method: "DELETE" }); onChanged(); onClose(); }
    catch (e) { show(e instanceof Error ? e.message : "지우지 못했습니다"); }
  };
  const tel = /^0\d{1,2}-\d{3,4}-\d{4}$/.test(c.contact) ? c.contact.replace(/-/g, "") : null;

  return (
    <Drawer onClose={onClose} label="상담 상세">
      <div className="dh">
        <div className="cs-dt"><b>{who(c)}</b><small>#{c.id} · 접수 {c.receivedOn}{c.createdByName ? ` · 등록 ${c.createdByName}` : ""}</small></div>
        <button type="button" className="ed-x" onClick={onClose} aria-label="닫기">✕</button>
      </div>
      <div className="db cs-db">
        <div className="ed-field"><span>상태</span>
          <Seg full value={c.status as ConsultStatus} options={CONSULT_STATUSES.map((s) => ({ v: s.key, label: s.label }))}
               onChange={(v) => { if (v !== c.status) void patch({ status: v }); }} /></div>
        <div className="cs-two">
          <label className="ed-field"><span>담당</span>
            <select className="ed-input" value={c.ownerId ?? ""} onChange={(e) => void patch({ ownerId: e.target.value ? Number(e.target.value) : null })}>
              <option value="">담당 없음</option>{pickPeople(meta, [c.ownerId]).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select></label>
          <div className="ed-field"><span>다음 연락일</span>
            <DateIn label="다음 연락일" value={c.nextOn ?? ""} onChange={(v) => void patch({ nextOn: v || null })} /></div>
        </div>
        <div className="cs-two">
          <label className="ed-field"><span>구분</span>
            <select className="ed-input" value={form.kind} onChange={(e) => { setForm({ ...form, kind: e.target.value }); void patch({ kind: e.target.value }); }}>
              <option value="">없음</option>{Array.from(new Set([...CONSULT_KINDS, form.kind].filter(Boolean))).map((k) => <option key={k}>{k}</option>)}
            </select></label>
          <label className="ed-field"><span>경로</span>
            <select className="ed-input" value={form.channel} onChange={(e) => { setForm({ ...form, channel: e.target.value }); void patch({ channel: e.target.value }); }}>
              <option value="">없음</option>{Array.from(new Set([...CONSULT_CHANNELS, form.channel].filter(Boolean))).map((k) => <option key={k}>{k}</option>)}
            </select></label>
        </div>
        <div className="cs-two">
          <label className="ed-field"><span>고객 이름 · 기관</span>
            <input className="ed-input" value={form.customer} maxLength={100} onChange={(e) => setForm({ ...form, customer: e.target.value })} onBlur={() => blur("customer")} /></label>
          <label className="ed-field"><span>연락처{tel && <a className="cs-tel" href={`tel:${tel}`}>전화</a>}</span>
            <input className="ed-input" value={form.contact} maxLength={100} onChange={(e) => setForm({ ...form, contact: e.target.value })} onBlur={() => blur("contact")} /></label>
        </div>
        <label className="ed-field"><span>상담 내용</span>
          <textarea className="ed-input" rows={4} value={form.body} maxLength={4000} onChange={(e) => setForm({ ...form, body: e.target.value })} onBlur={() => blur("body")} /></label>
        <label className="ed-field"><span>요청 사항</span>
          <textarea className="ed-input" rows={2} value={form.request} maxLength={2000} onChange={(e) => setForm({ ...form, request: e.target.value })} onBlur={() => blur("request")} /></label>

        <div className="ed-field">
          <span>연락 기록 <i className="cs-n">{d.notes.length}</i></span>
          <div className="cs-note-in">
            <input className="ed-input" value={note} maxLength={2000} placeholder="통화 · 메일 · 방문 내용 한 줄" aria-label="연락 기록"
                   onChange={(e) => setNote(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); void addNote(); } }} />
            <MinutePick value={noteMin} onChange={setNoteMin} />
            <button type="button" className="ed-btn sm pri" disabled={!note.trim()} onClick={() => void addNote()}>남기기</button>
          </div>
          {d.notes.map((n) => <div key={n.id} className="cs-note"><small>{kstTime(n.at)} · {n.authorName}{n.minutes != null && ` · ${n.minutes}분`}</small><p><NoteText body={n.body} path={path} /></p></div>)}
        </div>
      </div>
      <div className="df">
        {(c.createdById === me.id || me.lead) && <button type="button" className="ed-btn sm gh cs-del" onClick={() => void remove()}>지우기</button>}
        <span style={{ flex: 1 }} />
        {linked
          ? <button type="button" className="ed-btn sm" onClick={() => openTask(linked)}>업무 #{linked} 열기</button>
          : <button type="button" className="ed-btn sm" disabled={busy} onClick={() => void toTask()}>{busy ? "등록 중…" : "업무로 등록"}</button>}
      </div>
      {toast}
    </Drawer>
  );
}
