"use client";

// 회의 — 2026-11 개선: 「자유롭게 올리고 · 함께 보고 · 채팅하고 · 마칠 때 한 번에 저장」.
//
//   왼쪽 스테이지 [자료 | 회의록 | 영상]
//     자료  — 올린 파일 · 링크 보드. 화면 어디에나 끌어 놓기 · 여러 개 · 붙여넣기(최대 50MB).
//             누르면 크게 보고(이미지 · PDF · 영상), 「모두에게 띄우기」면 다른 사람 화면이 따라온다(0049).
//     회의록 — 함께 쓰는 회의록 · 내 메모(0045).   영상 — Jitsi(누를 때만 싣는다).
//   오른쪽 패널 [채팅 | 정리]
//     채팅  — 메시지 · 파일. 말풍선에서 바로 「결정」 · 「할 일」로. 링크는 자료에도 모인다.
//     정리  — 안건(지금 안건 · 다음) · 결정 · 할 일(적고 Enter → 담당 · 기한 고르는 창 → 업무).
//   마치기 — 「회의 끝내기」 하나로: 담을 것(회의록 · 결정·할 일 · 자료 · 채팅 · 내 메모) · PDF/Word/텍스트 고르고 저장 + 종료.
//            끝난 뒤에도 「회의 기록 저장」으로 다시 받는다(저장 단추는 이것 하나 — 2026-12 점검).
//            끝내면 「문서 › 회의록」에 페이지가 생긴다(서버).
//   할 일 — 「@이름」이 한 사람과 맞으면 그 사람, 아니면 고르게 한다. 기한(기본 다음 주)과 함께 업무가 되고,
//           업무 설명에 「회의 이름 · 날짜 · 링크」가 붙는다. 업무 만들기가 실패하면 실패라고 알리고 다시 할 수 있다.
//   연 사람 · 팀장 — 「···」에서 이름 고치기 · 회의 지우기(지운 뒤 목록에서 「되돌리기」).
//
// 실시간은 3초마다 묻기다(lib/meeting/index.ts 머리말).
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { addDays, initial, isEnter, md, todayKst } from "@/lib/core/rules";
import { printMinutes, saveText, saveWord, type MinutesDoc } from "@/lib/meeting/minutes-export";
import { uploadMeetingFile } from "@/lib/meeting/upload";
import { Modal, Seg, useToast } from "@/components/common/ui";
import { pfGet } from "@/components/insight/pf-cache";
import { METRIC_TAG, weekLine, type WeekIn } from "@/lib/insight/week-metrics";
import MeetingNotes, { type NotesState } from "./MeetingNotes";

type Kind = "agenda" | "link" | "decision" | "action" | "note" | "chat" | "file";
interface Item { id: number; kind: Kind; body: string; url: string | null; meta: Record<string, unknown>; createdBy: string; createdById: number; createdAt: string }
interface Attendee { id: number; name: string; present: boolean; joinedAt: string }
export interface MeetingData {
  id: number; title: string; status: "live" | "ended"; room: string; startedAt: string; endedAt: string | null;
  startedById: number; startedBy: string; items: Item[]; attendees: Attendee[]; minutes: unknown;
  notes?: NotesState;
  present?: { itemId: number; by: string; byId: number; at: string } | null;
  docPageId?: number | null; endedAuto?: boolean;
  /** 같은 이름의 지난 회의에서 아직 안 끝난 할 일(3차) */
  carry?: { meetingId: number; startedAt: string; items: { body: string; who: string | null; taskId: number | null; status: string }[] } | null;
}
const CARRY_ST: Record<string, string> = { proposed: "제안", todo: "시작 전", doing: "진행 중", review: "검토", open: "체크 안 함" };
interface Minutes { attendees: string[]; agenda: { body: string; done: boolean }[]; decisions: { body: string }[] }
type Stage = "files" | "notes" | "video";
type Pane = "chat" | "plan";

const EXT_BG: Record<string, string> = {
  PDF: "#e5484d", PPTX: "#d98a06", PPT: "#d98a06", XLSX: "#1fa971", XLS: "#1fa971", CSV: "#1fa971", DOCX: "#2f5bea", DOC: "#2f5bea",
  HWP: "#1f8fd6", HWPX: "#1f8fd6", MP4: "#7c5cd6", MOV: "#7c5cd6", WEBM: "#7c5cd6", ZIP: "#586174", LINK: "#0f6b4f",
};
const extOf = (name: string) => (name.split(".").pop() || "FILE").toUpperCase().slice(0, 4);
const isImg = (ext: string) => /^(PNG|JPG|JPEG|GIF|WEBP)$/.test(ext);
const isVid = (ext: string) => /^(MP4|MOV|WEBM)$/.test(ext);
const ts = (s: string) => Date.parse(s.replace(" ", "T").replace(/\+00$/, "Z").replace(/([+-]\d\d)$/, "$1:00"));
const hhmm = (s: string) => { const d = new Date(ts(s) + 9 * 3600e3); return `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`; };
/** 회의 시계 — 1초마다 **이 글자만** 다시 그린다(2026-12-21 렉: 예전엔 회의실 화면 전체가 1초마다 다시 그려졌다) */
function Clock({ start, endAt, off }: { start: number; endAt: number | null; off: boolean }) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    if (endAt !== null) return;
    const c = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(c);
  }, [endAt]);
  const sec = now === null ? 0 : Math.max(0, Math.floor(((endAt ?? now) - start) / 1000));
  return <span className={`rm-clock tn${off ? " off" : ""}`}>{mmss(sec)}</span>;
}

const mmss = (sec: number) => {
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return `${h ? `${h}:` : ""}${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
};
const mb = (n: unknown) => { const v = Number(n) || 0; return v < 1048576 ? `${Math.max(1, Math.round(v / 1024))}KB` : `${(v / 1048576).toFixed(1)}MB`; };
const host = (u: string | null) => { try { return new URL(u ?? "").hostname.replace(/^www\./, ""); } catch { return u ?? ""; } };
const URL_RE = /https?:\/\/[^\s<>"')\]]+/g;
const reactCount = (it: Item) => Object.entries((it.meta.reactions ?? {}) as Record<string, number[]>).filter(([, v]) => Array.isArray(v) && v.length);
/** 말풍선 글 — 링크는 눌러 열린다 */
function Linked({ text }: { text: string }) {
  const out: React.ReactNode[] = []; let last = 0;
  for (const m of Array.from(text.matchAll(URL_RE))) {
    if (m.index! > last) out.push(text.slice(last, m.index));
    out.push(<a key={m.index} href={m[0]} target="_blank" rel="noreferrer noopener">{m[0]}</a>);
    last = m.index! + m[0].length;
  }
  out.push(text.slice(last));
  return <>{out}</>;
}

interface JitsiApi { executeCommand: (c: string) => void; addListener: (e: string, f: (x: Record<string, unknown>) => void) => void; dispose: () => void }
declare global { interface Window { JitsiMeetExternalAPI?: new (domain: string, opts: Record<string, unknown>) => JitsiApi } }

export default function Room({ initial: init, me, lead, domain, people }: {
  initial: MeetingData; me: { id: number; name: string }; lead: boolean; domain: string; people: { id: number; name: string }[];
}) {
  const [m, setM] = useState<MeetingData>(init);
  const ended = m.status === "ended";
  // 한 장 배치(2026-12-18): 가운데는 늘 회의록부터, 오른쪽은 결정 · 할 일부터 — 채팅 · 자료 · 영상은 단추로
  const [stage, setStage] = useState<Stage>("notes");
  const [pane, setPane] = useState<Pane>("plan");
  const [view, setView] = useState<number | null>(null);          // 자료 크게 보기(항목 번호)
  const [follow, setFollow] = useState(true);                       // 남이 띄운 자료를 따라간다
  const [text, setText] = useState("");
  const [plan, setPlan] = useState({ agenda: "", decision: "", action: "" });
  const [linkText, setLinkText] = useState("");
  const [video, setVideo] = useState(false);
  const [mic, setMic] = useState(true);
  const [share, setShare] = useState(false);
  const [copied, setCopied] = useState(false);
  const [unread, setUnread] = useState(0);
  const [newIds, setNewIds] = useState<Set<number>>(new Set());
  const [notesNew, setNotesNew] = useState(false);
  const [uploading, setUploading] = useState(0);
  const [drag, setDrag] = useState(false);
  const [saving, setSaving] = useState<"end" | "save" | null>(null);
  const [busy, setBusy] = useState(false);
  const [todo, setTodo] = useState<{ body: string; who: number | ""; due: string; raw: string } | null>(null);   // 할 일 → 업무 창
  const [menu, setMenu] = useState(false);
  const [renaming, setRenaming] = useState<string | null>(null);
  const router = useRouter();
  const notesText = useRef<string | null>(null);   // 회의록 칸에 지금 적힌 글(저장 전이어도) — 기록 저장에 쓴다
  const memoText = useRef<string | null>(null);
  const [toast, showToast] = useToast();
  const chatRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const api = useRef<JitsiApi | null>(null);
  const seen = useRef<Set<number>>(new Set(init.items.map((i) => i.id)));
  const paneRef = useRef(pane); paneRef.current = pane;
  const stageNow = useRef(stage); stageNow.current = stage;
  const dragDepth = useRef(0);


  const lastPull = useRef("");
  const pull = useCallback(async () => {
    const r = await fetch(`/api/meetings/${init.id}`, { cache: "no-store" }).catch(() => null);
    if (!r?.ok) return;
    const d = (await r.json()) as { meeting: MeetingData };
    const fresh = d.meeting.items.filter((i) => !seen.current.has(i.id));
    if (fresh.length) {
      fresh.forEach((i) => seen.current.add(i.id));
      setNewIds(new Set(fresh.map((i) => i.id)));
      const others = fresh.filter((i) => (i.kind === "chat" || i.kind === "file") && i.createdById !== me.id).length;
      if (others && paneRef.current !== "chat") setUnread((u) => u + others);
    }
    // 3초마다 묻는다 — 바뀐 게 없으면 그대로 둔다(같은 내용의 새 객체로 화면 전체를 다시 그리지 않게)
    const raw = JSON.stringify(d.meeting);
    if (raw === lastPull.current) return;
    lastPull.current = raw;
    setM((prev) => {
      const r0 = prev.notes?.rev ?? 0, n1 = d.meeting.notes;
      if (n1 && n1.rev > r0 && n1.by && n1.by !== me.name && stageNow.current !== "notes") setNotesNew(true);
      return d.meeting;
    });
  }, [init.id, me.id, me.name]);

  useEffect(() => {
    if (ended) return;
    const t = setInterval(() => { if (document.visibilityState === "visible") void pull(); }, 3000);
    return () => clearInterval(t);
  }, [pull, ended]);

  // ── 모으기 ──────────────────────────────────────────────────
  const chat = useMemo(() => m.items.filter((i) => i.kind === "chat" || i.kind === "file").sort((a, b) => a.id - b.id), [m.items]);
  const by = useCallback((k: Kind) => m.items.filter((i) => i.kind === k).sort((a, b) => a.id - b.id), [m.items]);
  const agenda = by("agenda"), decisions = by("decision"), actions = by("action");
  const cur = agenda.findIndex((a) => !a.meta.done);
  const curItem = cur < 0 ? null : agenda[cur];
  const mats = useMemo(() => m.items.filter((i) => i.kind === "file" || i.kind === "link").sort((a, b) => a.id - b.id), [m.items]);
  const viewing = mats.find((i) => i.id === view) ?? null;
  const present = m.present ?? null;
  const presentedByOther = !!present && present.byId !== me.id;

  useEffect(() => { const el = chatRef.current; if (el) el.scrollTop = el.scrollHeight; }, [chat.length, pane]);
  // 남이 띄우면 따라간다 — 내가 다른 걸 열면 따라가기를 멈춘다
  useEffect(() => {
    if (present && presentedByOther && follow) { setStage("files"); setView(present.itemId); }
  }, [present?.itemId, presentedByOther, follow]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (view !== null && !mats.some((i) => i.id === view)) setView(null); }, [mats, view]);

  // ── 영상(Jitsi) ─────────────────────────────────────────────
  useEffect(() => {
    if (!video || !stageRef.current) return;
    let gone = false;
    const mount = () => {
      if (gone || !stageRef.current || !window.JitsiMeetExternalAPI) return;
      api.current = new window.JitsiMeetExternalAPI(domain, {
        roomName: m.room, parentNode: stageRef.current, width: "100%", height: "100%",
        userInfo: { displayName: me.name },
        configOverwrite: { prejoinPageEnabled: false, startWithAudioMuted: !mic },
        interfaceConfigOverwrite: { TOOLBAR_BUTTONS: [] },
      });
      api.current.addListener("audioMuteStatusChanged", (x) => setMic(!x.muted));
      api.current.addListener("screenSharingStatusChanged", (x) => setShare(!!x.on));
    };
    if (window.JitsiMeetExternalAPI) mount();
    else {
      const sc = document.createElement("script");
      sc.src = `https://${domain}/external_api.js`; sc.async = true; sc.onload = mount;
      sc.onerror = () => { if (!gone) { showToast("영상 서버에 연결하지 못했습니다"); setVideo(false); } };
      document.head.appendChild(sc);
    }
    return () => { gone = true; api.current?.dispose(); api.current = null; setShare(false); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [video, domain, m.room, me.name]);
  const toggleMic = () => { if (api.current) api.current.executeCommand("toggleAudio"); else setMic((x) => !x); };
  const toggleShare = () => {
    if (ended) return;
    if (!video) { setVideo(true); setTimeout(() => api.current?.executeCommand("toggleShareScreen"), 2500); return; }
    api.current?.executeCommand("toggleShareScreen");
  };

  // ── 쓰기 ────────────────────────────────────────────────────
  const fail = async (r: Response | null, msg: string) => { const d = r ? await r.json().catch(() => null) : null; showToast(d?.error ?? msg); };
  const send = (url: string, body: unknown, method = "POST") =>
    fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
  const act = async (itemId: number, op: string, extra: Record<string, unknown> = {}) => {
    const r = await send(`/api/meetings/${m.id}/items/${itemId}`, { op, ...extra }, "PATCH");
    if (!r?.ok) await fail(r, "바꾸지 못했습니다");
    void pull();
    return !!r?.ok;
  };
  const host_ = m.startedById === me.id || lead;

  /** 「@이름」 → 사람. 이름이 같거나, 앞부분이 맞는 사람이 딱 한 명일 때만(아니면 고르게 한다) */
  /** 안건 · 결정 올리기 · 할 일은 「업무로 등록」 창을 연다(채팅 말풍선에서 바로 바꿀 때도) */
  const addPlan = async (kind: "agenda" | "decision" | "action", raw: string) => {
    const t = raw.trim();
    if (!t || ended) return false;
    if (kind === "action") {
      // @담당 기호는 2026-12-17 걷어냄(한 줄 등록창과 같게) — 담당은 창에서 고른다
      setTodo({ body: t.replace(/\s+/g, " "), who: "", due: addDays(todayKst(), 7), raw });
      return false;   // 창에서 「등록」을 눌러야 올라간다
    }
    const r = await send(`/api/meetings/${m.id}`, { kind, body: t });
    if (!r?.ok) { await fail(r, "올리지 못했습니다"); return false; }
    void pull();
    return true;
  };
  /** 할 일 하나를 업무로 — 설명에 회의 이름 · 날짜 · 링크. 실패하면 알리고 「다시 시도」 */
  const toTask = async (itemId: number, body: string, who: number, due: string | null): Promise<boolean> => {
    const d = new Date(ts(m.startedAt) + 9 * 3600e3).toISOString().slice(0, 10);
    const description = `회의 「${m.title}」 · ${d}에서 나온 할 일\n${window.location.origin}/v3/room/${m.id}`;
    const tr = await send("/api/tasks", { title: body, assigneeId: who, status: "todo", dueDate: due, description });
    const dj = tr?.ok ? await tr.json().catch(() => ({})) : null;
    const taskId = Number(dj?.id ?? dj?.task?.id);
    if (!tr?.ok || !taskId) {
      const e = tr ? await tr.json().catch(() => null) : null;
      showToast(`할 일은 올렸지만 업무로 등록하지 못했습니다${e?.error ? ` — ${e.error}` : ""}`, { label: "다시 시도", run: () => void toTask(itemId, body, who, due) });
      void pull();
      return false;
    }
    await act(itemId, "task", { taskId });
    showToast(`업무 #${taskId} 로 등록했습니다`, { label: "열기", run: () => router.push(`/v3/room/${m.id}?task=${taskId}`, { scroll: false }) });
    return true;
  };
  const saveTodo = async () => {
    if (!todo || !todo.body.trim() || todo.who === "" || busy) return;
    setBusy(true);
    try {
      const r = await send(`/api/meetings/${m.id}`, { kind: "action", body: todo.body.trim(), meta: { assigneeId: todo.who, due: todo.due || undefined } });
      if (!r?.ok) { await fail(r, "올리지 못했습니다"); return; }
      const { id: itemId } = await r.json();
      setTodo(null);
      if (plan.action.trim() === todo.raw.trim()) setPlan((p) => ({ ...p, action: "" }));
      await toTask(itemId, todo.body.trim(), todo.who, todo.due || null);
    } finally { setBusy(false); void pull(); }
  };
  const submitPlan = async (kind: "agenda" | "decision" | "action") => {
    if (busy) return;
    if (kind === "action") { await addPlan("action", plan.action); return; }
    setBusy(true);
    try { if (await addPlan(kind, plan[kind])) setPlan((p) => ({ ...p, [kind]: "" })); } finally { setBusy(false); }
  };

  /** 링크 — 자료 보드에 모인다. 채팅에 붙인 링크도 같이 */
  const addLinks = async (urls: string[]) => {
    const have = new Set(mats.filter((i) => i.kind === "link").map((i) => i.url));
    for (const u of urls) if (!have.has(u)) await send(`/api/meetings/${m.id}`, { kind: "link", body: u, url: u });
  };
  const sendChat = async () => {
    const t = text.trim();
    if (!t || busy || ended) return;
    setBusy(true);
    try {
      const r = await send(`/api/meetings/${m.id}/chat`, { body: t });
      if (!r?.ok) return await fail(r, "보내지 못했습니다");
      setText("");
      const urls = t.match(URL_RE);
      if (urls) await addLinks(Array.from(new Set(urls)));
    } finally { setBusy(false); void pull(); }
  };
  const addLink = async () => {
    const t = linkText.trim();
    if (!t) return;
    const r = await send(`/api/meetings/${m.id}`, { kind: "link", body: t, url: t });
    if (!r?.ok) return fail(r, "링크를 올리지 못했습니다");
    setLinkText(""); void pull();
  };

  /** 파일 여러 개 — 하나씩 올리고, 실패한 것만 알린다 */
  const uploadAll = async (files: File[]) => {
    if (ended || !files.length) return;
    setUploading((n) => n + files.length);
    let ok = 0;
    for (const f of files) {
      try { await uploadMeetingFile(m.id, f); ok++; }
      catch (e) { showToast(e instanceof Error ? e.message : "올리지 못했습니다"); }
      finally { setUploading((n) => n - 1); }
    }
    if (ok) { showToast(`자료 ${ok}개를 올렸습니다`); if (stage === "video") setStage("files"); }
    void pull();
  };
  const onDragEnter = (e: React.DragEvent) => { if (ended || !e.dataTransfer.types.includes("Files")) return; dragDepth.current++; setDrag(true); };
  const onDragLeave = () => { dragDepth.current = Math.max(0, dragDepth.current - 1); if (!dragDepth.current) setDrag(false); };
  const onDrop = (e: React.DragEvent) => {
    if (!e.dataTransfer.files.length) return;
    e.preventDefault(); dragDepth.current = 0; setDrag(false);
    void uploadAll(Array.from(e.dataTransfer.files));
  };

  const nextAgenda = async () => { if (curItem && !ended) await act(curItem.id, "toggle"); };
  const checkAction = async (i: Item) => {
    const ok = await act(i.id, "check");
    const taskId = Number(i.meta.taskId);
    if (!ok || !taskId) return;
    // 업무에 못 옮기면(담당 · 만든 사람 · 팀장이 아님 등) 회의 쪽 체크도 되돌린다 — 회의는 「완료」, 업무는 「할 일」로 갈라지지 않게(2026-12-18)
    const r = await send(`/api/tasks/${taskId}`, { status: i.meta.done ? "todo" : "done" }, "PATCH");
    if (!r?.ok) { await act(i.id, "check"); await fail(r, "업무 상태를 바꾸지 못했습니다"); }
  };
  const presentNow = async (itemId: number | null) => {
    const r = await send(`/api/meetings/${m.id}`, { present: itemId }, "PATCH");
    if (!r?.ok) return fail(r, "띄우지 못했습니다");
    showToast(itemId ? "모두의 화면에 띄웠습니다" : "띄우기를 거뒀습니다");
    void pull();
  };
  const openMat = (id: number | null) => {
    setStage("files"); setView(id);
    if (presentedByOther && id !== present?.itemId) setFollow(false);
  };
  const rename = async () => {
    const t = (renaming ?? "").trim();
    if (!t) return;
    const r = await send(`/api/meetings/${m.id}`, { title: t }, "PATCH");
    if (!r?.ok) return fail(r, "이름을 바꾸지 못했습니다");
    setRenaming(null); showToast("이름을 바꿨습니다"); void pull();
  };
  const remove = async () => {
    setMenu(false);
    if (!window.confirm(`「${m.title}」 회의를 지울까요? 목록 · 결정 찾기에서 빠집니다. 지운 뒤 목록에서 되돌릴 수 있습니다.`)) return;
    const r = await fetch(`/api/meetings/${m.id}`, { method: "DELETE" }).catch(() => null);
    if (!r?.ok) return fail(r, "지우지 못했습니다");
    setVideo(false);
    router.push(`/v3/room?deleted=${m.id}`);
  };
  const invite = async () => {
    try { await navigator.clipboard.writeText(window.location.href); setCopied(true); setTimeout(() => setCopied(false), 1600); }
    catch { showToast("복사하지 못했습니다"); }
  };

  // ── 보기 ────────────────────────────────────────────────────
  const live = m.attendees.filter((a) => a.present);
  const face = live.length ? live : m.attendees.slice(0, 1);
  const start = ts(m.startedAt);
  const endAt = m.endedAt ? ts(m.endedAt) : null;
  /** 저장 창에 적는 회의 시간 — 창을 열 때 한 번 잰다 */
  const elapsed = () => mmss(Math.max(0, Math.floor(((endAt ?? Date.now()) - start) / 1000)));
  const fileSrc = (i: Item, dl = false) => `/api/meetings/${m.id}/files/${i.id}${dl ? "?dl=1" : ""}`;
  const nameOf = (id: unknown, fallback: string) => people.find((p) => p.id === Number(id))?.name ?? fallback;
  const idx = viewing ? mats.indexOf(viewing) : -1;
  const presentItem = present ? mats.find((i) => i.id === present.itemId) : null;

  // 자료 카드 — 컴포넌트가 아니라 그리기 함수(시계가 1초마다 다시 그려도 그림이 다시 붙지 않게)
  const mat = (i: Item) => {
    const ext = i.kind === "link" ? "LINK" : extOf(i.body);
    const canRm = !ended && (i.createdById === me.id || host_);
    const on = present?.itemId === i.id;
    return (
      <div key={i.id} className={`rm-mat${on ? " on" : ""}`} style={{ animation: newIds.has(i.id) ? "tileIn .4s var(--ease) backwards" : undefined }}>
        <button type="button" className="th" onClick={() => openMat(i.id)} aria-label={`${i.body} 크게 보기`}>
          {i.kind === "file" && isImg(ext) ? <img src={fileSrc(i)} alt="" loading="lazy" />
            : <span className="x" style={{ background: EXT_BG[ext] ?? "#586174" }}>{i.kind === "link" ? "링크" : ext}</span>}
          {on && <em>띄우는 중</em>}
        </button>
        <div className="mt">
          <b title={i.body}>{i.kind === "link" ? host(i.url) || i.body : i.body}</b>
          <small>{i.createdBy} · {i.kind === "file" ? mb(i.meta.size) : "링크"}</small>
        </div>
        {canRm && <button type="button" className="rm" onClick={() => void act(i.id, "remove")} aria-label={`${i.body} 내리기`} title="내리기">✕</button>}
      </div>
    );
  };

  // ── 마치기 · 기록 저장 ───────────────────────────────────────
  const docOf = async (inc: Record<string, boolean>): Promise<MinutesDoc> => {
    const minutes = (m.minutes ?? null) as Minutes | null;
    const d = new Date(start + 9 * 3600e3).toISOString().slice(0, 10);
    const memo = inc.memo ? (memoText.current ?? await fetch(`/api/meetings/${m.id}/memo`, { cache: "no-store" }).then((r) => r.json()).then((x) => String(x.memo?.body ?? "")).catch(() => "")) : undefined;
    return {
      title: m.title, date: d, time: `${hhmm(m.startedAt)} – ${m.endedAt ? hhmm(m.endedAt) : hhmm(new Date().toISOString())}`,
      attendees: minutes ? minutes.attendees : m.attendees.map((a) => a.name),
      notes: inc.notes ? notesText.current ?? m.notes?.body ?? "" : "",
      agenda: inc.plan ? (minutes ? minutes.agenda : agenda.map((a) => ({ body: a.body, done: !!a.meta.done }))) : [],
      decisions: inc.plan ? decisions.map((i) => (i.meta.decidedAt ? i.body : `${i.body} (제안)`)) : [],
      actions: inc.plan ? actions.map((i) => ({ body: i.body, who: nameOf(i.meta.assigneeId, i.createdBy), done: !!i.meta.done, due: typeof i.meta.due === "string" ? i.meta.due : undefined })) : [],
      links: inc.files ? mats.filter((i) => i.kind === "link").map((i) => ({ body: i.body, url: i.url })) : [],
      files: inc.files ? mats.filter((i) => i.kind === "file").map((i) => ({ name: i.body, who: i.createdBy, size: mb(i.meta.size) })) : undefined,
      chat: inc.chat ? chat.map((c) => ({ who: c.createdBy, at: hhmm(c.createdAt), body: c.kind === "file" ? `[자료] ${c.body}` : c.body })) : undefined,
      memo,
    };
  };
  const endNow = async (saved: boolean) => {
    const r = await fetch(`/api/meetings/${m.id}/end`, { method: "POST" }).catch(() => null);
    if (!r?.ok) { await fail(r, "끝내지 못했습니다"); return false; }
    const j = await r.json().catch(() => ({}));
    setVideo(false);
    const msg = `회의를 마쳤습니다${saved ? " · 기록을 저장했습니다" : ""}`;
    if (j.docPageId) showToast(`${msg} · 문서 › 회의록에 남겼습니다`, { label: "문서 열기", run: () => router.push(`/v3/docs/${j.docPageId}`) });
    else showToast(msg);
    return true;
  };
  const finish = async (inc: Record<string, boolean>, fmt: "pdf" | "word" | "text", andEnd: boolean) => {
    // PDF 는 인쇄 창을 먼저 연다 — 기다린 뒤에 열면 팝업이 막힌다
    const w = fmt === "pdf" ? window.open("", "_blank") : null;
    if (fmt === "pdf" && !w) { showToast("팝업이 막혔습니다. 이 사이트의 팝업을 허용해 주세요"); return; }
    const d = await docOf(inc);
    if (fmt === "pdf") printMinutes(d, w); else if (fmt === "word") saveWord(d); else saveText(d);
    if (andEnd) { if (!(await endNow(true))) return; }
    else showToast("기록을 저장했습니다");
    setSaving(null); void pull();
  };
  const endOnly = async () => {
    if (await endNow(false)) setSaving(null);
    void pull();
  };

  // 주간 지표 한 줄 — 핵심 지표와 같은 식의 숫자를 그날 값으로 안건에 남긴다(2026-12-21 주간 지표 리뷰 축소판)
  const [metBusy, setMetBusy] = useState(false);
  const addMetrics = async () => {
    if (metBusy || ended) return;
    setMetBusy(true);
    try {
      const r = await pfGet<{ latest: { takenAt: string } | null } & Omit<WeekIn, "takenAt" | "daily"> & { daily: WeekIn["daily"]; dailyCustomer?: WeekIn["daily"] }>("/api/ed/platform");
      if (!r.latest) { showToast("플랫폼 숫자가 아직 없어요"); return; }
      await addPlan("agenda", weekLine({ takenAt: r.latest.takenAt, users: r.users, passes: r.passes, daily: r.dailyCustomer ?? r.daily, internal: r.internal }));
    } catch (e) { showToast(e instanceof Error ? e.message : "지표를 불러오지 못했습니다"); }
    finally { setMetBusy(false); }
  };

  // 안건 — 왼쪽 줄(넓을 때) · 오른쪽 패널 맨 위(좁을 때). 같은 것을 두 자리에 그린다
  const agendaSec = (
              <div className="rm-ps ag">
                <div className="h"><b>안건</b><span className="tn">{agenda.filter((a) => a.meta.done).length}/{agenda.length}</span>
                  {!ended && <button type="button" className="mx" disabled={metBusy} title="핵심 지표 숫자를 오늘 값으로 안건에 한 줄 남깁니다" onClick={() => void addMetrics()}>+ 지표</button>}
                  {curItem && !ended && <button type="button" className="nx" onClick={() => void nextAgenda()}>다음 →</button>}</div>
                {agenda.map((it, i) => {
                  const done = !!it.meta.done, isCur = i === cur;
                  return (
                    <div key={it.id} className={`rm-it${isCur ? " cur" : ""}${done ? " past" : ""}${it.body.startsWith(`${METRIC_TAG} `) ? " met" : ""}`}>
                      <span className={`num${isCur ? " cur" : done ? " ok" : ""}`}>{done ? "✓" : i + 1}</span>
                      <div className="tx"><span className="b">{it.body}</span></div>
                      {!ended && (it.createdById === me.id || host_) && <button type="button" className="rm" onClick={() => void act(it.id, "remove")} aria-label="내리기">✕</button>}
                    </div>
                  );
                })}
                {!ended && <PlanIn value={plan.agenda} ph="+ 안건 · Enter" onChange={(v) => setPlan((p) => ({ ...p, agenda: v }))} onEnter={() => void submitPlan("agenda")} />}
              </div>
  );

  return (
    <>
      <div className="rm-head">
        <div className="rm-ttl">
          <Link href="/v3/room" className="ed-crumb">회의 /</Link>
          <div className="rm-tl">
            <h1>{m.title}</h1>
            <span className={`rm-live${ended ? " off" : ""}`}><i />{ended ? (m.endedAuto ? "종료됨 · 아무도 없어 저절로" : "종료됨") : `진행 중 · ${live.length || 1}명`}</span>
            {m.docPageId && <Link href={`/v3/docs/${m.docPageId}`} className="rm-doclink">문서 › 회의록 →</Link>}
          </div>
        </div>
        <div className="rm-hr">
          <Clock start={start} endAt={endAt} off={ended} />
          <div className="rm-faces">{face.map((a) => <span key={a.id} title={a.name}>{initial(a.name)}</span>)}</div>
          {!ended && <button type="button" className={`rm-link${copied ? " ok" : ""}`} onClick={() => void invite()}>{copied ? "복사됨 ✓" : "초대 링크"}</button>}
          <button type="button" className="rm-link" onClick={() => setSaving("save")}>회의 기록 저장</button>
          {!ended && host_ && <button type="button" className="rm-end" onClick={() => setSaving("end")}>회의 끝내기</button>}
          {host_ && (
            <div className="rm-more">
              <button type="button" className="rm-link" aria-label="회의 더보기" aria-expanded={menu} onClick={() => setMenu((x) => !x)}>···</button>
              {menu && (
                <div className="rm-expm" role="menu" onMouseLeave={() => setMenu(false)}>
                  <button type="button" role="menuitem" onClick={() => { setMenu(false); setRenaming(m.title); }}>이름 고치기</button>
                  <button type="button" role="menuitem" className="rm-del" onClick={() => void remove()}>회의 지우기<small>실수로 연 회의 · 목록에서 되돌릴 수 있음</small></button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      <div className={`rm-main${drag ? " drop" : ""}`} onDragEnter={onDragEnter} onDragLeave={onDragLeave}
           onDragOver={(e) => { if (drag) e.preventDefault(); }} onDrop={onDrop}>
        {drag && <div className="rm-dropov"><b>놓으면 회의 자료로 올립니다</b><span>여러 개 · 최대 50MB</span></div>}
        <aside className="rm-ag" aria-label="안건">{agendaSec}</aside>
        <section className={`rm-stage${stage === "notes" ? " lite" : ""}`}>
          <div className="rm-glow" /><div className="rm-dots" />
          <div className="rm-top">
            <div className="rm-sseg" role="tablist" aria-label="스테이지">
              {([["notes", "회의록"], ["files", `자료${mats.length ? ` ${mats.length}` : ""}`], ["video", "영상"]] as [Stage, string][]).map(([k, l]) => (
                <button key={k} type="button" role="tab" aria-selected={stage === k} className={stage === k ? "on" : undefined}
                        onClick={() => { setStage(k); if (k === "notes") setNotesNew(false); }}>
                  {l}{k === "notes" && notesNew && <i className="dot" />}
                </button>
              ))}
            </div>
            {stage !== "notes" && curItem && <span className="rm-cur">지금 안건 · {curItem.body}</span>}
            <span style={{ flex: 1 }} />
            {uploading > 0 && <span className="rm-upl">올리는 중 {uploading}개</span>}
          </div>

          {present && presentItem && !ended && (
            <div className="rm-pbar">
              <span className="pl">●</span>
              <span className="t">{present.byId === me.id ? "내가" : `${present.by} 님이`} 「{presentItem.body}」 을(를) 모두에게 띄웠습니다</span>
              {present.byId === me.id
                ? <button type="button" onClick={() => void presentNow(null)}>띄우기 그만</button>
                : follow
                  ? <button type="button" onClick={() => setFollow(false)}>따라가기 끄기</button>
                  : <button type="button" className="go" onClick={() => { setFollow(true); openMat(present.itemId); }}>따라가기</button>}
            </div>
          )}

          <div className="rm-body">
            {stage === "files" && (viewing ? (
              <div className="rm-doc">
                <div className="rm-dh">
                  <button type="button" className="b" onClick={() => openMat(null)}>← 자료 목록</button>
                  <span className="x" style={{ background: EXT_BG[viewing.kind === "link" ? "LINK" : extOf(viewing.body)] ?? "#586174" }}>{viewing.kind === "link" ? "링크" : extOf(viewing.body)}</span>
                  <span className="n">{viewing.body}</span><span className="w">{viewing.createdBy}</span>
                  <span className="nav">
                    <button type="button" className="b" disabled={idx <= 0} onClick={() => openMat(mats[idx - 1].id)} aria-label="이전 자료">‹</button>
                    <span className="tn">{idx + 1}/{mats.length}</span>
                    <button type="button" className="b" disabled={idx >= mats.length - 1} onClick={() => openMat(mats[idx + 1].id)} aria-label="다음 자료">›</button>
                  </span>
                  {!ended && (present?.itemId === viewing.id && present.byId === me.id
                    ? <button type="button" className="b" onClick={() => void presentNow(null)}>띄우기 그만</button>
                    : <button type="button" className="b pri" onClick={() => void presentNow(viewing.id)}>모두에게 띄우기</button>)}
                  {viewing.kind === "file"
                    ? <a className="b" href={fileSrc(viewing, true)}>받기</a>
                    : <a className="b" href={viewing.url ?? "#"} target="_blank" rel="noreferrer noopener">새 창</a>}
                </div>
                {(() => {
                  const ext = viewing.kind === "link" ? "LINK" : extOf(viewing.body);
                  if (viewing.kind === "file" && isImg(ext)) return <div className="rm-dv img"><img src={fileSrc(viewing)} alt={viewing.body} /></div>;
                  if (viewing.kind === "file" && ext === "PDF") return <div className="rm-dv"><iframe title={viewing.body} src={fileSrc(viewing)} /></div>;
                  if (viewing.kind === "file" && isVid(ext)) return <div className="rm-dv img"><video src={fileSrc(viewing)} controls playsInline /></div>;
                  return (
                    <div className="rm-dv card">
                      <span className="x" style={{ background: EXT_BG[ext] ?? "#586174" }}>{viewing.kind === "link" ? "링크" : ext}</span>
                      <b>{viewing.kind === "link" ? host(viewing.url) : viewing.body}</b>
                      <small>{viewing.kind === "link" ? viewing.url : `${mb(viewing.meta.size)} · ${viewing.createdBy}`}</small>
                      {viewing.kind === "file"
                        ? <a className="ed-btn pri" href={fileSrc(viewing, true)}>내려받아 열기</a>
                        : <a className="ed-btn pri" href={viewing.url ?? "#"} target="_blank" rel="noreferrer noopener">새 창에서 열기</a>}
                      {viewing.kind === "file" && <em>이 형식은 화면에서 미리 볼 수 없습니다</em>}
                    </div>
                  );
                })()}
              </div>
            ) : (
              <div className="rm-board">
                {!ended && (
                  <div className="rm-bh">
                    <label className="up">+ 파일 올리기<input type="file" multiple onChange={(e) => { const fs = Array.from(e.target.files ?? []); e.target.value = ""; void uploadAll(fs); }} /></label>
                    <div className="lk">
                      <input value={linkText} onChange={(e) => setLinkText(e.target.value)} placeholder="링크 붙여넣기 · Enter" aria-label="링크"
                             onKeyDown={(e) => { if (isEnter(e)) { e.preventDefault(); void addLink(); } }} />
                    </div>
                    <span className="hint">화면 어디에나 끌어 놓아도 됩니다 · 최대 50MB</span>
                  </div>
                )}
                {mats.length ? (
                  <div className="rm-grid">{mats.map(mat)}</div>
                ) : (
                  <div className="rm-bempty">
                    <b>아직 올린 자료가 없습니다</b>
                    <span>{ended ? "이 회의에는 자료가 없습니다" : "파일을 끌어 놓거나 「+ 파일 올리기」 · 채팅에 붙인 링크도 여기 모입니다"}</span>
                  </div>
                )}
              </div>
            ))}
            {stage === "notes" && (
              <MeetingNotes meetingId={m.id} remote={m.notes ?? { body: "", rev: 0, by: null, at: null }}
                            onSaved={(n) => { lastPull.current = ""; setM((x) => ({ ...x, notes: n })); }}
                            onText={(t) => { notesText.current = t; }} onMemo={(t) => { memoText.current = t; }}
                            digest={() => {
                              const out: string[] = [];
                              const ds = decisions.filter((i) => i.meta.decidedAt);
                              if (ds.length) out.push("[결정]", ...ds.map((x) => `- ${x.body}`));
                              if (actions.length) out.push(...(out.length ? [""] : []), "[할 일]", ...actions.map((a) => `- ${a.body} (@${nameOf(a.meta.assigneeId, a.createdBy)}${typeof a.meta.due === "string" ? ` · ${md(a.meta.due)}까지` : ""})`));
                              return out.join("\n");
                            }} onToast={showToast} docHref={ended && m.docPageId ? `/v3/docs/${m.docPageId}` : undefined} />
            )}
            <div className="rm-jit" ref={stageRef} style={{ display: stage === "video" && video ? undefined : "none" }} />
            {stage === "video" && !video && (
              <div className="rm-off">
                <div className="rm-av"><span className="r1" /><span className="r2" /><b>{initial(me.name)}</b></div>
                {!ended && <button type="button" className="rm-on" onClick={() => setVideo(true)}>영상 켜기</button>}
              </div>
            )}
          </div>
          {stage === "video" && !ended && (
            <div className="rm-dock">
              <div>
                <button type="button" className={mic ? "on" : undefined} onClick={toggleMic}>{mic ? "마이크" : "음소거"}</button>
                <button type="button" className={video ? "on" : undefined} onClick={() => setVideo((v) => !v)}>{video ? "영상 끄기" : "영상 켜기"}</button>
                <button type="button" className={share ? "on" : undefined} onClick={toggleShare}>{share ? "공유 중" : "화면 공유"}</button>
              </div>
            </div>
          )}
        </section>

        <aside className="rm-panel">
          <div className="rm-ph">
            {pane === "chat"
              ? <><button type="button" className="bk" onClick={() => setPane("plan")}>← 결정 · 할 일</button><b>채팅</b></>
              : <b>결정 · 할 일</b>}
            <span style={{ flex: 1 }} />
            {pane !== "chat" && (
              <button type="button" className="ch" onClick={() => { setPane("chat"); setUnread(0); }}>
                채팅<span className="tn">{chat.length}</span>{unread > 0 && <b className="bd">{unread}</b>}
              </button>
            )}
          </div>

          {pane === "chat" ? (
            <>
              <div className="rm-chat" ref={chatRef}>
                {chat.map((c, i) => {
                  const mine = c.createdById === me.id;
                  const showName = i === 0 || chat[i - 1].createdById !== c.createdById;
                  const rs = reactCount(c);
                  const ext = extOf(c.body);
                  return (
                    <div key={c.id} className={`rm-msg${mine ? " me" : ""}`} style={{ animation: newIds.has(c.id) ? "msgIn .35s var(--ease) backwards" : undefined }}>
                      {showName && <span className="nm">{mine ? "나" : c.createdBy} · {hhmm(c.createdAt)}</span>}
                      {c.kind === "file" ? (
                        <button type="button" className="rm-file" onClick={() => openMat(c.id)}>
                          {isImg(ext) ? <img className="tb" src={fileSrc(c)} alt="" loading="lazy" /> : <span className="x" style={{ background: EXT_BG[ext] ?? "#586174" }}>{ext}</span>}
                          <span className="tx"><b>{c.body}</b><small>{mb(c.meta.size)} · 크게 보기</small></span>
                        </button>
                      ) : (
                        <div className="rm-bw">
                          <div className="bb"><Linked text={c.body} /></div>
                          {!ended && (
                            <span className="qa">
                              <button type="button" onClick={async () => { if (await addPlan("decision", c.body)) showToast("결정으로 올렸습니다"); }}>결정</button>
                              <button type="button" onClick={() => void addPlan("action", c.body)}>할 일</button>
                            </span>
                          )}
                        </div>
                      )}
                      {rs.length > 0 && <span className="rc">{rs.map(([e, v]) => `${e} ${v.length}`).join("  ")}</span>}
                    </div>
                  );
                })}
                {!chat.length && <div className="rm-empty">첫 메시지를 남겨 보세요 · 파일은 끌어 놓거나 붙여넣기</div>}
              </div>
              {!ended && (
                <div className="rm-foot">
                  <div className="rm-in">
                    <label title="파일 올리기(여러 개)" aria-label="파일 올리기">📎<input type="file" multiple onChange={(e) => { const fs = Array.from(e.target.files ?? []); e.target.value = ""; void uploadAll(fs); }} /></label>
                    <input value={text} onChange={(e) => setText(e.target.value)} placeholder="메시지 · Enter" aria-label="메시지"
                           onKeyDown={(e) => { if (isEnter(e)) { e.preventDefault(); void sendChat(); } }}
                           onPaste={(e) => { const fs = Array.from(e.clipboardData?.files ?? []); if (fs.length) { e.preventDefault(); void uploadAll(fs); } }} />
                    <button type="button" className="go" onClick={() => void sendChat()} disabled={!text.trim() || busy}>보내기</button>
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="rm-plan">
              <div className="rm-ag-in">{agendaSec}</div>
              {!ended && m.carry && m.carry.items.length > 0 && (
                <div className="rm-ps carry">
                  <div className="h"><b>지난 회의에서 남은 할 일</b><span className="tn">{m.carry.items.length}</span>
                    <Link href={`/v3/room/${m.carry.meetingId}`} className="nx" title="같은 이름으로 앞서 끝난 회의">{md(new Date(ts(m.carry.startedAt) + 9 * 3600e3).toISOString().slice(0, 10))} 회의 →</Link></div>
                  {m.carry.items.map((it, n) => (
                    <div key={n} className="rm-it">
                      <span className={`num cst ${it.status}`} aria-hidden="true" />
                      <div className="tx"><span className="b">{it.body}</span>
                        <span className="s">{it.who ? `@${it.who} · ` : ""}{CARRY_ST[it.status] ?? it.status}
                          {it.taskId ? <> · <Link href={`/v3/room/${m.id}?task=${it.taskId}`} scroll={false}>업무 #{it.taskId}</Link></> : null}</span></div>
                      <button type="button" className="ok" title="이번 회의 안건으로 올려 다시 다룹니다" onClick={() => void addPlan("agenda", it.body)}>안건으로</button>
                    </div>
                  ))}
                </div>
              )}
              <div className="rm-ps">
                <div className="h"><b>결정</b><span className="tn">{decisions.length}</span></div>
                {decisions.map((it) => (
                  <div key={it.id} className="rm-it">
                    <span className={`num${it.meta.decidedAt ? " ok" : ""}`}>{it.meta.decidedAt ? "✓" : "?"}</span>
                    <div className="tx"><span className="b">{it.body}</span><span className="s">{it.meta.decidedAt ? "결정" : "제안"} · {it.createdBy}</span></div>
                    {!it.meta.decidedAt && host_ && !ended && <button type="button" className="ok" onClick={() => void act(it.id, "decide")}>확정</button>}
                    {!ended && (it.createdById === me.id || host_) && <button type="button" className="rm" onClick={() => void act(it.id, "remove")} aria-label="내리기">✕</button>}
                  </div>
                ))}
                {!ended && <PlanIn value={plan.decision} ph="+ 결정 사항 · Enter" onChange={(v) => setPlan((p) => ({ ...p, decision: v }))} onEnter={() => void submitPlan("decision")} />}
              </div>
              <div className="rm-ps">
                <div className="h"><b>할 일</b><span className="tn">{actions.filter((a) => a.meta.done).length}/{actions.length}</span></div>
                {actions.map((it) => (
                  <div key={it.id} className={`rm-it${it.meta.done ? " done" : ""}`}>
                    <button type="button" className={`ed-check${it.meta.done ? " on" : ""}`} disabled={ended} aria-label="할 일 완료" onClick={() => void checkAction(it)}>{it.meta.done ? "✓" : ""}</button>
                    <div className="tx"><span className="b">{it.body}</span>
                      <span className="s">@{nameOf(it.meta.assigneeId, it.createdBy)}{typeof it.meta.due === "string" ? ` · ${md(it.meta.due)}까지` : ""}
                        {it.meta.taskId ? <> · <Link href={`/v3/room/${m.id}?task=${Number(it.meta.taskId)}`} scroll={false}>업무 #{Number(it.meta.taskId)}</Link></>
                          : !ended && (it.createdById === me.id || host_)
                            ? <> · <button type="button" className="rm-retry" onClick={() => void toTask(it.id, it.body, Number(it.meta.assigneeId) || me.id, typeof it.meta.due === "string" ? it.meta.due : null)}>업무로 등록</button></>
                            : " · 업무 없음"}</span></div>
                    {!ended && (it.createdById === me.id || host_) && <button type="button" className="rm" onClick={() => void act(it.id, "remove")} aria-label="내리기">✕</button>}
                  </div>
                ))}
                {!ended && <PlanIn value={plan.action} ph="+ 할 일 · Enter (담당 · 기한 고르고 업무로)" onChange={(v) => setPlan((p) => ({ ...p, action: v }))} onEnter={() => void submitPlan("action")} />}
              </div>
            </div>
          )}
        </aside>
      </div>

      {todo && (
        <Modal onClose={() => setTodo(null)} label="할 일 → 업무" width={440}>
          <div className="am-h"><b className="rm-sh">할 일 → 업무로 등록</b><span style={{ flex: 1 }} />
            <button type="button" className="ed-x" onClick={() => setTodo(null)} aria-label="닫기">✕</button></div>
          <div className="am-b">
            <label className="am-f"><span>할 일</span>
              <input className="ed-input" value={todo.body} maxLength={300} autoFocus onChange={(e) => setTodo({ ...todo, body: e.target.value })}
                     onKeyDown={(e) => { if (isEnter(e)) { e.preventDefault(); void saveTodo(); } }} /></label>
            <div className="am-grid">
              <label className="am-f"><span>담당{todo.who === "" && <small className="rm-need"> 골라 주세요</small>}</span>
                <select className="ed-input" value={todo.who} onChange={(e) => setTodo({ ...todo, who: e.target.value ? Number(e.target.value) : "" })}>
                  <option value="">담당 고르기</option>
                  {people.map((p) => <option key={p.id} value={p.id}>{p.id === me.id ? `나 · ${p.name}` : p.name}</option>)}
                </select></label>
              <label className="am-f"><span>기한</span>
                <input type="date" className="ed-input" value={todo.due} min={todayKst()} onChange={(e) => setTodo({ ...todo, due: e.target.value })} /></label>
            </div>
            <small className="rm-hint">업무 설명에 이 회의 이름 · 날짜 · 링크가 붙습니다</small>
          </div>
          <div className="am-foot"><span style={{ flex: 1 }} />
            <button type="button" className="ed-btn sm" onClick={() => setTodo(null)}>취소</button>
            <button type="button" className="ed-btn sm pri" disabled={!todo.body.trim() || todo.who === "" || busy} onClick={() => void saveTodo()}>{busy ? "등록 중…" : "올리고 업무로 등록"}</button>
          </div>
        </Modal>
      )}
      {renaming !== null && (
        <Modal onClose={() => setRenaming(null)} label="회의 이름 고치기" width={420}>
          <div className="am-h"><b className="rm-sh">회의 이름 고치기</b><span style={{ flex: 1 }} />
            <button type="button" className="ed-x" onClick={() => setRenaming(null)} aria-label="닫기">✕</button></div>
          <div className="am-b">
            <input className="ed-input" value={renaming} maxLength={120} autoFocus aria-label="회의 이름" onChange={(e) => setRenaming(e.target.value)}
                   onKeyDown={(e) => { if (isEnter(e)) { e.preventDefault(); void rename(); } }} />
          </div>
          <div className="am-foot"><span style={{ flex: 1 }} />
            <button type="button" className="ed-btn sm" onClick={() => setRenaming(null)}>취소</button>
            <button type="button" className="ed-btn sm pri" disabled={!renaming.trim() || renaming.trim() === m.title} onClick={() => void rename()}>바꾸기</button>
          </div>
        </Modal>
      )}
      {saving && (
        <SaveModal ending={saving === "end"} counts={{ files: mats.length, chat: chat.length, decisions: decisions.length, actions: actions.length, notes: !!m.notes?.body.trim() }}
                   time={elapsed()} people={m.attendees.length}
                   onClose={() => setSaving(null)} onSave={(inc, fmt) => void finish(inc, fmt, saving === "end")} onEndOnly={() => void endOnly()} />
      )}
      {toast}
    </>
  );
}

function PlanIn({ value, ph, onChange, onEnter }: { value: string; ph: string; onChange: (v: string) => void; onEnter: () => void }) {
  return (
    <input className="rm-pin" value={value} placeholder={ph} aria-label={ph}
           onChange={(e) => onChange(e.target.value)} onKeyDown={(e) => { if (isEnter(e)) { e.preventDefault(); onEnter(); } }} />
  );
}

/** 마치기 · 기록 저장 — 담을 것과 형식만 고르면 한 번에 */
function SaveModal({ ending, counts, time, people, onClose, onSave, onEndOnly }: {
  ending: boolean; counts: { files: number; chat: number; decisions: number; actions: number; notes: boolean }; time: string; people: number;
  onClose: () => void; onSave: (inc: Record<string, boolean>, fmt: "pdf" | "word" | "text") => void; onEndOnly: () => void;
}) {
  const [inc, setInc] = useState({ notes: true, plan: true, files: true, chat: false, memo: false });
  const [fmt, setFmt] = useState<"pdf" | "word" | "text">("pdf");
  const opts: [keyof typeof inc, string, string][] = [
    ["notes", "회의록", counts.notes ? "함께 쓴 본문" : "비어 있음"],
    ["plan", "안건 · 결정 · 할 일", `결정 ${counts.decisions} · 할 일 ${counts.actions}`],
    ["files", "자료 · 링크 목록", `${counts.files}개`],
    ["chat", "채팅 기록", `${counts.chat}개`],
    ["memo", "내 메모", "나만 보는 메모"],
  ];
  return (
    <Modal onClose={onClose} label={ending ? "회의 마치기" : "기록 저장"} width={460}>
      <div className="am-h"><b className="rm-sh">{ending ? "회의 마치기" : "회의 기록 저장"}</b><span style={{ flex: 1 }} />
        <button type="button" className="ed-x" onClick={onClose} aria-label="닫기">✕</button></div>
      <div className="am-b">
        <div className="rm-sum"><span><b className="tn">{time}</b>진행</span><span><b className="tn">{people}</b>참석</span><span><b className="tn">{counts.files}</b>자료</span><span><b className="tn">{counts.chat}</b>채팅</span></div>
        <div className="am-f">
          <span>담을 것</span>
          <div className="rm-inc">
            {opts.map(([k, l, s]) => (
              <label key={k} className={inc[k] ? "on" : undefined}>
                <input type="checkbox" checked={inc[k]} onChange={(e) => setInc((x) => ({ ...x, [k]: e.target.checked }))} />
                <b>{l}</b><small>{s}</small>
              </label>
            ))}
          </div>
        </div>
        <div className="am-f">
          <span>형식</span>
          <Seg value={fmt} onChange={setFmt} options={[{ v: "pdf", label: "PDF" }, { v: "word", label: "Word" }, { v: "text", label: "텍스트" }]} />
          <small className="rm-hint">{fmt === "pdf" ? "인쇄 창에서 「PDF로 저장」" : fmt === "word" ? ".doc · 한글 · 구글 문서도 열림" : ".txt"}</small>
        </div>
      </div>
      <div className="am-foot">
        {ending && <button type="button" className="ed-btn sm gh" onClick={onEndOnly}>저장 없이 끝내기</button>}
        <span style={{ flex: 1 }} />
        <button type="button" className="ed-btn sm" onClick={onClose}>취소</button>
        <button type="button" className="ed-btn sm pri" onClick={() => onSave(inc, fmt)}>{ending ? "저장하고 끝내기" : "저장"}</button>
      </div>
      <div className="rm-endnote">{ending ? "끝내면 「문서 › 회의록」에 결정 · 할 일 · 회의록 페이지가 생깁니다" : "회의록 · 결정 · 할 일 · 자료 · 채팅 · 내 메모 중 고른 것만 담습니다"}
      </div>
    </Modal>
  );
}
