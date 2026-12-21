"use client";

// 공통 프레임 — 배경 레이어 · 상단 메뉴바(로고 · 캡슐 메뉴 · 검색 · 알림 · 테마 · 계정) · LIVE 티커 (DESIGN.md 3장).
// 업무 상세 드로어도 여기서 띄운다: 어느 화면이든 주소에 `?task=ID` 가 붙으면 열린다.
// 최근 활동 창은 LIVE 줄을 누르거나 주소에 `?activity=1` 이 붙으면 열린다.
import Link from "next/link";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ACCOUNT_SCREENS, MENU, menuOn, PORTAL_URL } from "@/lib/v3/nine";
import { V3_BASE } from "@/lib/v3/routes";
import { DENIED_PARAM, deniedReason } from "@/lib/denied";
import { ago, initial } from "@/lib/ed/core";
import { KIND_LABEL, type ActivityKind } from "@/lib/activity-kinds";
import TaskDrawer from "./TaskDrawer";
import Agent from "./Agent";
import { Drawer, Modal, typing, useToast } from "./ui";
import AddModal, { type AddPreset } from "./AddModal";
import CalFeed from "./CalFeed";
import { loadRequestCount } from "./data";
import Intro, { INTRO_BOOT } from "./Intro";

export interface FrameUser { id: number; name: string; roleLabel: string; lead: boolean; admin: boolean; mustChange?: boolean }

const THEME_KEY = "eduino-theme";

/**
 * 테마 — 고른 값(localStorage)이 있으면 그것, 없으면 **컴퓨터 설정을 따른다**(2026-12 점검).
 * 고르기 전에는 컴퓨터 설정이 바뀌면 화면도 따라 바뀐다.
 */
export function useTheme(): [string, () => void] {
  const [theme, setTheme] = useState("light");
  useEffect(() => {
    setTheme(document.documentElement.dataset.theme === "dark" ? "dark" : "light");
    const mq = window.matchMedia?.("(prefers-color-scheme: dark)");
    if (!mq) return;
    const onSys = () => {
      let picked: string | null = null;
      try { picked = localStorage.getItem(THEME_KEY); } catch { /* 못 읽으면 고른 값이 없는 것 */ }
      if (picked === "dark" || picked === "light") return;
      const t = mq.matches ? "dark" : "light";
      document.documentElement.dataset.theme = t; setTheme(t);
    };
    mq.addEventListener?.("change", onSys);
    return () => mq.removeEventListener?.("change", onSys);
  }, []);
  const toggle = useCallback(() => {
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem(THEME_KEY, next); } catch { /* 저장 못 해도 이 화면은 바뀐다 */ }
    setTheme(next);
  }, []);
  return [theme, toggle];
}

/** 배경 — blob 2 · 점 그리드 · 커서를 따라오는 빛 */
export function Backdrop() {
  const spot = useRef<HTMLElement>(null);
  useEffect(() => {
    let raf = 0;
    const move = (e: MouseEvent) => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => { if (spot.current) spot.current.style.transform = `translate(${e.clientX}px,${e.clientY}px)`; });
    };
    window.addEventListener("mousemove", move, { passive: true });
    return () => { window.removeEventListener("mousemove", move); cancelAnimationFrame(raf); };
  }, []);
  return (
    <div className="ed-bg" aria-hidden="true"><i className="a" /><i className="b" /><i className="g" /><i className="s" ref={spot} /></div>
  );
}

/** 사내포털 바로가기 — 새 탭. 아이콘 하나(2026-12-17 줄임), 이름은 툴팁 */
function PortalLink() {
  return (
    <a className="ed-pill ed-portal" href={PORTAL_URL} target="_blank" rel="noopener noreferrer" title="사내포털 바로가기 (새 탭)" aria-label="사내포털 바로가기 (새 탭)">
      <svg className="bd" viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
        <rect x="3.5" y="2.5" width="9" height="15" rx="1.4" fill="none" stroke="currentColor" strokeWidth="1.6" />
        <path d="M12.5 8h3a1 1 0 0 1 1 1v8.5h-4" fill="none" stroke="currentColor" strokeWidth="1.6" />
        <path d="M6.5 6h3M6.5 9h3M6.5 12h3M7.5 17.5v-2.5h1v2.5" stroke="currentColor" strokeWidth="1.4" fill="none" />
      </svg>
    </a>
  );
}

export function ThemePill() {
  const [theme, toggle] = useTheme();
  return <button type="button" className="ed-pill" title="테마" onClick={toggle}>{theme === "dark" ? "라이트" : "다크"}</button>;
}

/** 주소에 값 하나를 더하거나 뺀다 — 드로어 · 창을 보던 화면 위에 연다 */
function useQueryNav() {
  const router = useRouter();
  const path = usePathname() ?? "";
  return useCallback((set: Record<string, string | null>, href?: string) => {
    const [base, search = ""] = (href ?? `${path}${window.location.search}`).split("?");
    const q = new URLSearchParams(search);
    for (const [k, v] of Object.entries(set)) { if (v === null) q.delete(k); else q.set(k, v); }
    const to = q.toString() ? `${base}?${q}` : base;
    if (base === path) router.replace(to, { scroll: false }); else router.push(to);
  }, [path, router]);
}

/* ══ 알림 — 종 아이콘 + 숫자 ════════════════════════════════════════ */
interface Note { id: number; kind: ActivityKind; refType: string; refId: number | null; snippet: string; read: boolean; bundleCount: number; actorName: string | null; createdAt: string }

/** 알림 하나가 가는 곳. 업무는 **보던 화면 위에** 상세 창으로 연다(`?task=`). 갈 곳이 없으면 `null` */
function noteTarget(n: Note, lead: boolean): { task: number } | { href: string } | null {
  if (n.refType === "task" && n.refId) return { task: n.refId };
  if (n.refType === "monthly_report" && n.refId) return { href: `${V3_BASE}/report?r=${n.refId}` };
  // 보고서 번호가 없는 월간 보고 알림 — 팀장에게 가는 마감 요약, 아직 안 낸 팀원에게 가는 독촉
  if (n.refType === "monthly_report") return { href: lead ? `${V3_BASE}/reports?v=members` : `${V3_BASE}/report` };
  if (n.refType === "person" && n.refId) return { href: `${V3_BASE}/people/${n.refId}` };
  if (n.refType === "worklog") return { href: `${V3_BASE}/log` };
  if (n.refType === "stats") return { href: `${V3_BASE}/people/team` };
  if (n.refType === "request") return { href: `${V3_BASE}/requests` };
  if (n.refType === "meeting" && n.refId) return { href: `${V3_BASE}/room/${n.refId}` };
  if (n.refType === "doc" && n.refId) return { href: `${V3_BASE}/docs/${n.refId}` };
  if (n.refType === "consult" && n.refId) return { href: `${V3_BASE}/consult?c=${n.refId}` };
  // 「오늘 관제」(팀장에게 가는 아침 요약 — lib/control-watch.ts)는 팀원별 현황에서 본다
  if (n.refType === "system") return { href: `${V3_BASE}/control` };
  return null;
}

function Bell({ lead, onActivity }: { lead: boolean; onActivity: () => void }) {
  const nav = useQueryNav();
  const router = useRouter();
  const [unread, setUnread] = useState(0);
  const [sysUnread, setSysUnread] = useState(0);
  const [notes, setNotes] = useState<Note[] | null>(null);
  const load = useCallback(async () => {
    const r = await fetch("/api/notifications", { cache: "no-store" }).catch(() => null);
    if (!r?.ok) return;
    const d = await r.json();
    setUnread(d.unread ?? 0); setSysUnread(d.systemUnread ?? 0);
    return (d.items ?? []).slice(0, 40) as Note[];
  }, []);
  useEffect(() => {
    void load();
    const t = setInterval(() => { if (document.visibilityState === "visible") void load(); }, 60000);
    return () => clearInterval(t);
  }, [load]);
  const open = async () => setNotes((await load()) ?? []);
  const mark = (body: unknown) => fetch("/api/notifications", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
  const go = async (n: Note) => {
    if (!n.read) await mark({ id: n.id, action: "read" });
    const t = noteTarget(n, lead);
    if (!t) { setNotes((await load()) ?? []); return; }   // 갈 곳 없는 옛 알림 — 읽음으로만
    setNotes(null); void load();
    if ("task" in t) nav({ task: String(t.task) });
    else router.push(t.href);
  };
  const total = unread + sysUnread;
  return (
    <>
      <button type="button" className="ed-pill ed-bell" onClick={() => void open()} aria-label={total > 0 ? `알림 ${total}건 안 읽음` : "알림"} title="알림">
        <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true"><path d="M10 2.8a4.6 4.6 0 0 0-4.6 4.6v2.7L4 12.9v1h12v-1l-1.4-2.8V7.4A4.6 4.6 0 0 0 10 2.8Zm-1.9 12.4a1.9 1.9 0 0 0 3.8 0" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" /></svg>
        {unread > 0 ? <i className="ed-cnt">{unread > 99 ? "99+" : unread}</i> : sysUnread > 0 ? <i className="nd" /> : null}
      </button>
      {notes && (
        <Drawer onClose={() => setNotes(null)} width={420} label="알림">
          <div className="dh">
            <div style={{ flex: 1, fontSize: 20, fontWeight: 700 }}>알림</div>
            {total > 0 && <button type="button" className="ed-btn sm" onClick={async () => { await mark({ all: true }); setNotes((await load()) ?? []); }}>모두 읽음</button>}
            <button type="button" className="ed-x" onClick={() => setNotes(null)} aria-label="닫기">✕</button>
          </div>
          <div className="db" style={{ gap: 2 }}>
            {notes.length === 0 ? <div className="ed-empty">새 알림 없음</div> : notes.map((n) => (
              <button key={n.id} type="button" className="ed-note" onClick={() => void go(n)} data-new={n.read ? undefined : "1"}>
                <span className="k">{KIND_LABEL[n.kind] ?? n.kind}</span>
                <span className="s">{n.snippet}{n.bundleCount > 1 ? ` · ${n.bundleCount}개` : ""}</span>
                <em>{n.actorName ? `${n.actorName} · ` : ""}{ago(n.createdAt.replace(" ", "T").replace(/\+00$/, "Z"))}</em>
              </button>
            ))}
          </div>
          <div className="df" style={{ gap: 8 }}>
            <button type="button" className="ed-btn sm" onClick={() => { setNotes(null); onActivity(); }}>최근 활동 보기</button>
            <span className="ed-sp" style={{ flex: 1 }} />
            <Link className="ed-btn sm gh" href={`${V3_BASE}/me#push`} onClick={() => setNotes(null)}>알림 설정</Link>
          </div>
        </Drawer>
      )}
    </>
  );
}

/* ══ 계정 메뉴 ══════════════════════════════════════════════════════ */
function Account({ user, onHelp, onCal }: { user: FrameUser; onHelp: () => void; onCal: () => void }) {
  const [theme, toggleTheme] = useTheme();
  const box = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const onDown = (e: MouseEvent) => { if (box.current?.open && !box.current.contains(e.target as Node)) box.current.open = false; };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && box.current) box.current.open = false; };
    document.addEventListener("mousedown", onDown); document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey); };
  }, []);
  const close = () => { if (box.current) box.current.open = false; };
  // 계정 메뉴의 화면은 `ACCOUNT_SCREENS` 한 곳에서 — 화면도 같은 조건으로 막는다
  const links = ACCOUNT_SCREENS.filter((s) => !s.who || (s.who === "admin" ? user.admin : user.lead));
  return (
    <details className="ed-acct" ref={box}>
      <summary aria-label="계정 메뉴">
        <span className="ed-av">{initial(user.name)}</span>
        <span className="nm">{user.name}</span><span className="cv">▼</span>
      </summary>
      <div className="ed-menu">
        <div className="pf">
          <span className="ed-av lg">{initial(user.name)}</span>
          <div style={{ minWidth: 0 }}><b>{user.name}</b><small>{user.roleLabel}</small></div>
        </div>
        <hr />
        {links.map((s) => <Link key={s.href} href={s.href} onClick={close}>{s.label}</Link>)}
        <Link href={`${V3_BASE}/me#push`} onClick={close}>알림 설정</Link>
        <button type="button" onClick={() => { close(); onCal(); }} title="구글 · 아이폰 달력에서 팀 일정과 내 기한 보기">달력 앱에 연결</button>
        <button type="button" onClick={toggleTheme}>{theme === "dark" ? "라이트 모드" : "다크 모드"}</button>
        <button type="button" onClick={() => { close(); onHelp(); }}>도움말</button>
        <hr />
        <a className="out" href="/api/auth/logout">로그아웃</a>
      </div>
    </details>
  );
}

/* ══ LIVE 티커 · 최근 활동 창 ════════════════════════════════════════ */
interface Tick { id: number; who: string | null; message: string; at: string; taskId?: number | null }
const splitWho = (t: Tick) => {
  // 「권정혁이(가) 업무 완료 — "…"」 → 이름(굵게) + 나머지
  const name = t.who ?? "";
  let rest = t.message;
  if (name && rest.startsWith(name)) rest = rest.slice(name.length).replace(/^이\(가\)\s*/, "").replace(/^(이|가)\s+/, "");
  return { name, rest };
};

// 남색 · 노랑 스킨(시작 인트로와 같은 결) — 화면마다 시안 확인 뒤 하나씩 넓힌다(홈 일정 · 내 업무). 넓힐 때는 이 조건만 바꾼다.
const skinOn = (p: string) => p === V3_BASE || [`${V3_BASE}/calendar`, `${V3_BASE}/my`, `${V3_BASE}/room`, `${V3_BASE}/reports`, `${V3_BASE}/report`, `${V3_BASE}/log`, `${V3_BASE}/docs`, `${V3_BASE}/tasks`, `${V3_BASE}/control`, `${V3_BASE}/goals`,
  `${V3_BASE}/about`, `${V3_BASE}/requests`, `${V3_BASE}/people`, `${V3_BASE}/pulse`, `${V3_BASE}/an`, `${V3_BASE}/insights`, `${V3_BASE}/platform`, `${V3_BASE}/consult`,
  `${V3_BASE}/me`, `${V3_BASE}/members`, `${V3_BASE}/settings`].some((b) => p === b || p.startsWith(`${b}/`));

// 띠를 머리 줄 높이로만 — 업무 메뉴 네 탭(2026-12-21 시안 3), 인사이트 · 계정 화면(2026-12-21 스킨 통일). 홈(일정 · 팀 소개) · 회의 · 보고 · 문서는 넓은 띠
const slimOn = (p: string) => [`${V3_BASE}/my`, `${V3_BASE}/requests`, `${V3_BASE}/tasks`, `${V3_BASE}/control`, `${V3_BASE}/people`, `${V3_BASE}/goals`,
  `${V3_BASE}/pulse`, `${V3_BASE}/an`, `${V3_BASE}/insights`, `${V3_BASE}/platform`, `${V3_BASE}/consult`, `${V3_BASE}/me`, `${V3_BASE}/members`, `${V3_BASE}/settings`].some((b) => p === b || p.startsWith(`${b}/`));

const LIVE_FOLD = "ed-live-folded";
/** LIVE 티커 — 최신 활동 1줄. 20초마다 묻고, 바뀌면 tickIn. 누르면 최근 활동 창 */
function LiveTicker({ onOpen }: { onOpen: () => void }) {
  const [t, setT] = useState<Tick | null>(null);
  const [, setNow] = useState(0);
  useEffect(() => {
    let alive = true;
    const load = async () => {
      const r = await fetch("/api/live", { cache: "no-store" }).catch(() => null);
      if (!r?.ok || !alive) return;
      const d = await r.json();
      const top = (d.entries ?? [])[0] as Tick | undefined;
      if (top) {
        setT((cur) => (cur?.id === top.id ? cur : top));
        window.dispatchEvent(new CustomEvent("ed:live", { detail: d.entries }));
      }
      setNow(Date.now());
    };
    void load();
    const iv = setInterval(() => { if (document.visibilityState === "visible") void load(); }, 20000);
    window.addEventListener("ed:changed", load);
    return () => { alive = false; clearInterval(iv); window.removeEventListener("ed:changed", load); };
  }, []);
  // 접기 — 이 브라우저에 기억한다. 접으면 오른쪽 아래 작은 「LIVE」 만 남고, 누르면 다시 편다
  const [folded, setFolded] = useState(false);
  useEffect(() => { try { setFolded(localStorage.getItem(LIVE_FOLD) === "1"); } catch { /* 저장소 없음 */ } }, []);
  const fold = (v: boolean) => { setFolded(v); try { if (v) localStorage.setItem(LIVE_FOLD, "1"); else localStorage.removeItem(LIVE_FOLD); } catch { /* 저장소 없음 */ } };
  const s = t ? splitWho(t) : null;
  if (folded) return <button type="button" className="ed-live-mini" onClick={() => fold(false)} title="LIVE 줄 펴기" aria-label="LIVE 줄 펴기">LIVE</button>;
  return (
    <footer className="ed-live">
      <button type="button" className="ed-live-btn" onClick={onOpen} title="최근 활동 모아 보기" aria-label="최근 활동 모아 보기">
        <span>LIVE</span>
        <div key={t?.id ?? 0}>{s ? <>{s.name && <b>{s.name}</b>}{s.rest}<small>{ago(t!.at)}</small></> : <small className="q0">새 활동 없음</small>}</div>
        <em aria-hidden="true">모아 보기 ›</em>
      </button>
      <button type="button" className="ed-live-x" onClick={() => fold(true)} title="LIVE 줄 접기" aria-label="LIVE 줄 접기">⌄</button>
    </footer>
  );
}

function ActivityPanel({ onClose, onPick }: { onClose: () => void; onPick: (taskId: number) => void }) {
  const [scope, setScope] = useState<"team" | "me">("team");
  const [rows, setRows] = useState<Tick[] | null>(null);
  useEffect(() => {
    let alive = true;
    setRows(null);
    void fetch(`/api/activity?scope=${scope}`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : { entries: [] }))
      .then((d) => { if (alive) setRows(d.entries ?? []); }).catch(() => alive && setRows([]));
    return () => { alive = false; };
  }, [scope]);
  return (
    <Drawer onClose={onClose} width={420} label="최근 활동">
      <div className="dh">
        <div style={{ flex: 1, fontSize: 20, fontWeight: 700 }}>최근 활동</div>
        <div className="ed-seg" role="tablist">
          <button type="button" className={scope === "team" ? "on" : undefined} aria-pressed={scope === "team"} onClick={() => setScope("team")}>팀</button>
          <button type="button" className={scope === "me" ? "on" : undefined} aria-pressed={scope === "me"} onClick={() => setScope("me")}>나</button>
        </div>
        <button type="button" className="ed-x" onClick={onClose} aria-label="닫기">✕</button>
      </div>
      <div className="db" style={{ gap: 0 }}>
        {rows === null ? <div className="ed-empty">불러오는 중</div> : rows.length === 0 ? <div className="ed-empty">아직 활동이 없습니다</div> : rows.map((r) => {
          const { name, rest } = splitWho(r);
          const body = <><span className="s">{name && <b>{name}</b>}{rest}</span><em>{ago(r.at)}</em></>;
          return r.taskId
            ? <button key={r.id} type="button" className="ed-act" onClick={() => onPick(r.taskId!)}>{body}</button>
            : <div key={r.id} className="ed-act">{body}</div>;
        })}
      </div>
    </Drawer>
  );
}

/** `?activity=1` 로 열고(없어진 「활동」 화면의 대신) 닫으면 주소에서 뺀다 */
function ActivityHost({ open, setOpen }: { open: boolean; setOpen: (v: boolean) => void }) {
  const sp = useSearchParams();
  const nav = useQueryNav();
  const fromUrl = sp.get("activity") === "1";
  if (!open && !fromUrl) return null;
  return <ActivityPanel onClose={() => { setOpen(false); if (fromUrl) nav({ activity: null }); }}
                        onPick={(id) => { setOpen(false); nav({ task: String(id), activity: null }); }} />;
}

/* ══ 앱 전체 검색 — 머리의 「검색」 · ⌘K / Ctrl+K ═════════════════════ */
interface Hit { kind: "task" | "person" | "doc" | "meeting" | "consult"; id: number; title: string; meta: string; href: string }
const KIND_NAME: Record<Hit["kind"], string> = { task: "업무", person: "사람", doc: "문서", meeting: "회의", consult: "고객상담" };

// 바로가기 — 검색어가 비었거나 이름이 맞으면 결과 위에(2026-12). focus= 는 그 화면이 칸에 커서를 둔다
interface Act { kind: "act"; id: number; title: string; meta: string; words: string; go: "new" | string }
const ACTS: Act[] = [
  { kind: "act", id: 1, title: "새 업무", meta: "N", words: "새 업무 등록 추가 할일", go: "new" },
  { kind: "act", id: 2, title: "회의 열기", meta: "회의", words: "회의 열기 시작 예약", go: `${V3_BASE}/room?focus=1` },
  { kind: "act", id: 3, title: "업무일지 쓰기", meta: "보고", words: "업무일지 일지 기록 쓰기", go: `${V3_BASE}/log?focus=1` },
  { kind: "act", id: 4, title: "하루 한 줄", meta: "오늘 상태 · 한 줄", words: "하루 한 줄 오늘 상태 집중 외근 휴가", go: `${V3_BASE}/calendar?focus=day` },
];

function SearchPalette({ onClose, onNew }: { onClose: () => void; onNew: () => void }) {
  const nav = useQueryNav();
  const router = useRouter();
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [recent, setRecent] = useState(true);
  const [sel, setSel] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { setTimeout(() => input.current?.focus(), 30); }, []);
  useEffect(() => {
    let alive = true;
    const t = setTimeout(async () => {
      const r = await fetch(`/api/search?q=${encodeURIComponent(q.trim())}`, { cache: "no-store" }).catch(() => null);
      const d = r?.ok ? await r.json() : { hits: [], recent: !q.trim() };
      if (alive) { setHits(d.hits ?? []); setRecent(!!d.recent); setSel(0); }
    }, q.trim() ? 160 : 0);
    return () => { alive = false; clearTimeout(t); };
  }, [q]);
  const pick = (h: Hit | Act) => {
    onClose();
    if (h.kind === "act") { if (h.go === "new") onNew(); else router.push(h.go); return; }
    if (h.href.startsWith("?task=")) nav({ task: String(h.id) });
    else router.push(h.href);
  };
  const qq = q.trim();
  const acts = qq ? ACTS.filter((a) => a.words.includes(qq)) : ACTS;
  const list: (Hit | Act)[] = [...acts, ...(hits ?? [])];
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setSel((i) => Math.min(list.length - 1, i + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setSel((i) => Math.max(0, i - 1)); }
    else if (e.key === "Enter" && !e.nativeEvent.isComposing && list[sel]) { e.preventDefault(); pick(list[sel]); }
  };
  let last = "";
  return (
    <Modal onClose={onClose} width={560} label="검색">
      <div className="ed-pal">
        <input ref={input} className="ed-input" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onKey}
               placeholder="업무 · 사람 · 문서 · 회의 · 고객상담 찾기" aria-label="검색어" />
        <div className="ed-pal-list" role="listbox" aria-label="검색 결과">
          {hits === null && !acts.length ? <div className="ed-empty">찾는 중</div> : list.length === 0 ? <div className="ed-empty">{qq ? "찾은 것이 없습니다" : "검색어를 넣어 주세요"}</div> : list.map((h, i) => {
            const head = h.kind !== last ? (last = h.kind, <div key={`h-${h.kind}`} className="ed-pal-h">{h.kind === "act" ? "바로가기" : recent ? `최근 ${KIND_NAME[h.kind]}` : KIND_NAME[h.kind]}</div>) : null;
            return [head,
              <button key={`${h.kind}-${h.id}`} type="button" role="option" aria-selected={i === sel} className={i === sel ? "on" : undefined}
                      onMouseEnter={() => setSel(i)} onClick={() => pick(h)}>
                <b>{h.title}</b><small>{h.meta}</small>
              </button>];
          })}
        </div>
        <div className="ed-pal-f"><span>↑↓ 고르기 · Enter 열기 · Esc 닫기</span></div>
      </div>
    </Modal>
  );
}

/* ══ 처음 안내 · 도움말 ════════════════════════════════════════════ */
const GUIDE: { t: string; d: string }[] = [
  { t: "홈", d: "이번 달 일정과 내 업무 요약. 로그인하면 여기서 시작합니다." },
  { t: "업무", d: "내 업무(받은 · 보낸 요청 포함) · 전체 업무 · 팀원 · 목표. 맨 위 한 줄 입력창에서 바로 등록합니다." },
  { t: "회의", d: "회의를 열고, 함께 회의록과 결정 · 할 일을 남깁니다." },
  { t: "보고", d: "업무일지 · 내 월간 보고 · 팀 실적 보고를 한곳에서 씁니다." },
  { t: "문서", d: "팀 문서와 표. 「나만」으로 두면 나만 봅니다." },
  { t: "인사이트", d: "핵심 지표(근거와 함께) · 분석(유입 → 수업 → 콘텐츠 → 비용) · 전체 데이터 · 고객 응대(연락 · 상담)." },
  { t: "새 업무 · 검색 · 알림", d: "오른쪽 위 「+ 업무」나 N 키로 어디서든 업무를 적고, 검색(⌘K · Ctrl+K)으로 찾거나 바로가기를 고릅니다. 종 모양은 알림." },
  { t: "내 이름 메뉴", d: "내 정보 · 알림 설정 · 달력 앱에 연결 · 다크 모드 · 도움말." },
];
function Guide({ onClose }: { onClose: () => void }) {
  return (
    <Modal onClose={onClose} width={520} label="도움말">
      <div className="ed-guide">
        <h2>통합업무관리 둘러보기</h2>
        <p>위쪽 메뉴 여섯 개로 모든 화면에 갑니다.</p>
        <ol>{GUIDE.map((g) => <li key={g.t}><b>{g.t}</b><span>{g.d}</span></li>)}</ol>
        <p className="tip">이 안내는 오른쪽 위 내 이름 › <b>도움말</b>에서 언제든 다시 볼 수 있습니다.</p>
        <div style={{ display: "flex", justifyContent: "flex-end" }}><button type="button" className="ed-btn pri" onClick={onClose}>시작하기</button></div>
      </div>
    </Modal>
  );
}

/* ══ 로그인 유지 — 쓰는 동안 연장 · 끊기면 로그인 화면으로 ═══════════ */
function useSessionKeeper() {
  useEffect(() => {
    // ① API 가 401 이면 — 정말 세션이 없는지 한 번 더 보고 로그인 화면으로(보던 주소를 싣는다)
    const orig = window.fetch;
    let leaving = false;
    const patched: typeof fetch = async (input, init) => {
      const res = await orig(input, init);
      if (res.status === 401 && !leaving) {
        const raw = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
        const u = new URL(raw, window.location.href);
        if (u.origin === window.location.origin && u.pathname.startsWith("/api/") && !/^\/api\/(auth|mcp|cron)\//.test(u.pathname)) {
          const me = await orig("/api/auth/me", { cache: "no-store" }).catch(() => null);
          if (me && me.status === 401 && !leaving) {
            leaving = true;
            const next = encodeURIComponent(window.location.pathname + window.location.search);
            window.location.assign(`/api/auth/logout?reason=inactive&next=${next}`);
          }
        }
      }
      return res;
    };
    window.fetch = patched;
    // ② 쓰는 동안 연장 — 화면을 열 때와, 움직임이 있으면 30분에 한 번까지
    let last = 0;
    const renew = () => {
      if (Date.now() - last < 30 * 60 * 1000 || document.visibilityState !== "visible") return;
      last = Date.now();
      void orig("/api/auth/renew", { method: "POST" }).catch(() => null);
    };
    renew();
    const evs = ["pointerdown", "keydown"] as const;
    evs.forEach((e) => window.addEventListener(e, renew, { passive: true }));
    document.addEventListener("visibilitychange", renew);
    return () => {
      if (window.fetch === patched) window.fetch = orig;
      evs.forEach((e) => window.removeEventListener(e, renew));
      document.removeEventListener("visibilitychange", renew);
    };
  }, []);
}

/** 권한 없는 화면에서 돌아왔을 때 — 그 이유 한 줄(lib/denied). 닫을 때까지 남고, 닫으면 주소에서도 뺀다 */
function DeniedToast() {
  const sp = useSearchParams();
  const nav = useQueryNav();
  const reason = deniedReason(sp.toString());
  if (!reason) return null;
  return <div className="ed-toast dnote" role="status">{reason}<button type="button" className="dnote-x" onClick={() => nav({ [DENIED_PARAM]: null })} aria-label="닫기">✕</button></div>;
}

/** 받은 요청 중 대기 — 「업무」 메뉴와 「업무 요청」 탭에 숫자. 화면을 옮기거나 바뀌면 다시 묻는다 */
function useRequestCount(path: string): number {
  const [n, setN] = useState(0);
  useEffect(() => {
    let alive = true;
    const load = async (fresh = false) => { const v = await loadRequestCount(fresh); if (alive) setN(v); };
    const changed = () => void load(true);
    void load();
    const iv = setInterval(() => { if (document.visibilityState === "visible") void load(true); }, 60000);
    window.addEventListener("ed:changed", changed);
    return () => { alive = false; clearInterval(iv); window.removeEventListener("ed:changed", changed); };
  }, [path]);
  return n;
}
const Cnt = ({ n }: { n: number }) => (n > 0 ? <i className="ed-cnt" aria-label={`새 요청 ${n}건`}>{n > 99 ? "99+" : n}</i> : null);

function DrawerHost() {
  const sp = useSearchParams();
  const nav = useQueryNav();
  const id = Number(sp.get("task"));
  if (!Number.isInteger(id) || id <= 0) return null;
  return <TaskDrawer key={id} id={id} onClose={() => nav({ task: null })} />;
}

/** 가로로 밀리는 줄 — 켜진 항목을 가운데로 당기고, 더 있는 쪽을 `data-more` 로 알린다(CSS 가 흐린다) */
function useEdgeFade(path: string): [React.RefObject<HTMLElement>, string, () => void] {
  const ref = useRef<HTMLElement>(null);
  const [more, setMore] = useState("");
  const measure = useCallback(() => {
    const n = ref.current;
    if (!n) { setMore(""); return; }
    const l = n.scrollLeft > 2, r = n.scrollLeft + n.clientWidth < n.scrollWidth - 2;
    setMore(l && r ? "both" : l ? "l" : r ? "r" : "");
  }, []);
  useEffect(() => {
    const n = ref.current;
    const on = n?.querySelector<HTMLElement>("a.on");
    if (n && on && n.scrollWidth > n.clientWidth) n.scrollLeft = on.offsetLeft - (n.clientWidth - on.offsetWidth) / 2;
    measure();
  }, [path, measure]);
  useEffect(() => { window.addEventListener("resize", measure); return () => window.removeEventListener("resize", measure); }, [measure]);
  return [ref, more, measure];
}

export default function Frame({ user, agent = false, children }: { user: FrameUser; agent?: boolean; children: React.ReactNode }) {
  const path = usePathname() ?? "";
  // 긴 문서형 화면은 페이지 전체가 스크롤된다
  const scroll = [`${V3_BASE}/people`, `${V3_BASE}/requests`, `${V3_BASE}/consult`, `${V3_BASE}/about`].some((p) => path.startsWith(p));
  const reqN = useRequestCount(path);
  useSessionKeeper();
  // 하위 탭 줄 — 업무 · 보고 · 고객 묶음 안에서 화면을 옮긴다
  const group = MENU.find((m) => m.tabs && menuOn(path, m.match));
  const subTabs = (group?.tabs ?? []).filter((t) => !t.lead || user.lead);
  useEffect(() => { document.body.classList.toggle("ed-scroll-page", scroll); }, [scroll]);
  const [activity, setActivity] = useState(false);
  const [search, setSearch] = useState(false);
  const [guide, setGuide] = useState(false);
  const [cal, setCal] = useState(false);
  // 어디서든 새 업무 — 머리의 「+ 업무」 · N 키(2026-12). 화면에 자기 N 이 있으면(내 업무 · 전체 업무의 등록 칸) 그쪽이 먼저다
  const [adding, setAdding] = useState<AddPreset | null>(null);
  const [toast, showToast] = useToast();
  const router = useRouter();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.isComposing || typing(e.target)) return;
      if (document.querySelector(".ed-drawer, .ed-modal, [role=dialog]")) return;
      const k = e.key.toLowerCase();
      if (k === "n" || k === "ㅜ") { e.preventDefault(); setAdding({ kind: "task" }); }
    };
    // window 에 건다 — 화면 쪽 document 바로가기가 먼저 돌고, 막았으면(defaultPrevented) 여기는 건너뛴다
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // ⌘K / Ctrl+K — 어디서든 검색 창
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "k") { e.preventDefault(); setSearch((s) => !s); }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
  // 처음 로그인한 사람 — 메뉴를 짧게 소개한다(본 뒤에는 계정 메뉴 › 도움말). 비밀번호부터 바꿀 사람은 그 뒤에
  useEffect(() => {
    if (user.mustChange) return;
    void fetch("/api/onboarding", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((d) => { if (d?.show) setGuide(true); }).catch(() => {});
  }, [user.mustChange]);
  const closeGuide = () => {
    setGuide(false);
    void fetch("/api/onboarding", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }).catch(() => null);
  };

  // 좁은 화면에서 메뉴 캡슐 · 하위 탭이 가로로 밀릴 때 — 지금 화면이 보이게 당기고, 더 있는 쪽 끝을 흐리게
  const [nav, more, measure] = useEdgeFade(path);
  const [sub, subMore, subMeasure] = useEdgeFade(path);
  const [kbd, setKbd] = useState("⌘K");
  useEffect(() => { if (!/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)) setKbd("Ctrl K"); }, []);

  return (
    <div className={`ed-app${scroll ? " scroll" : ""}${skinOn(path) ? ` sk${slimOn(path) ? " slim" : ""}` : ""}`}>
      {/* 시작 인트로 — 그날 처음이면 화면이 그려지기 전에 바탕부터 덮는다 */}
      <script dangerouslySetInnerHTML={{ __html: INTRO_BOOT }} />
      <Intro />
      <Backdrop />
      <header className="ed-top">
        <Link href={`${V3_BASE}/calendar`} className="ed-logo" aria-label="홈으로">
          <img className="lt" src="/brand/ed-mark.png" alt="" /><img className="dk" src="/brand/ed-mark-dark.png" alt="" />
          <b><span>통합업무관리</span><span>AI 로봇 플랫폼팀</span></b>
        </Link>
        <nav className="ed-nav" aria-label="메뉴" ref={nav} data-more={more || undefined} onScroll={measure}>
          {MENU.filter((m) => !m.lead || user.lead).map((m) => {
            const on = menuOn(path, m.match);
            return <Link key={m.label} href={m.href} className={on ? "on" : undefined} aria-current={on ? "page" : undefined}>{m.label}{m.tabs?.some((t) => t.count === "requests") && !on && <Cnt n={reqN} />}</Link>;
          })}
        </nav>
        <div className="ed-right">
          <PortalLink />
          <button type="button" className="ed-pill ed-add" onClick={() => setAdding({ kind: "task" })} title="새 업무 (N)" aria-label="새 업무">+ 업무</button>
          <button type="button" className="ed-pill ed-find" onClick={() => setSearch(true)} title="검색 (⌘K · Ctrl+K)" aria-label="검색">
            <svg viewBox="0 0 20 20" width="15" height="15" aria-hidden="true"><circle cx="8.8" cy="8.8" r="5.3" fill="none" stroke="currentColor" strokeWidth="1.7" /><path d="m12.8 12.8 4 4" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" /></svg>
            <span className="lb">검색</span><kbd>{kbd}</kbd>
          </button>
          {agent && <Agent />}
          <Bell lead={user.lead} onActivity={() => setActivity(true)} />
          <Account user={user} onHelp={() => setGuide(true)} onCal={() => setCal(true)} />
        </div>
      </header>
      {user.mustChange && <div className="ed-pwnote" role="status">임시 비밀번호로 들어왔습니다. 아래 <b>비밀번호</b>에서 새 비밀번호로 바꿔 주세요.</div>}
      <main className="ed-main">{subTabs.length > 0 && (
        <nav className="ed-sub" aria-label={`${group!.label} 하위 메뉴`} ref={sub} data-more={subMore || undefined} onScroll={subMeasure}>
          {subTabs.map((t) => {
            const on = menuOn(path, t.match);
            return <Link key={t.href} href={t.href} className={on ? "on" : undefined} aria-current={on ? "page" : undefined}>{t.label}{t.count === "requests" && <Cnt n={reqN} />}</Link>;
          })}
        </nav>
      )}{children}</main>
      <LiveTicker onOpen={() => setActivity(true)} />
      <Suspense fallback={null}><DrawerHost /><DeniedToast /><ActivityHost open={activity} setOpen={setActivity} /></Suspense>
      {search && <SearchPalette onClose={() => setSearch(false)} onNew={() => setAdding({ kind: "task" })} />}
      {guide && <Guide onClose={closeGuide} />}
      {cal && <CalFeed onClose={() => setCal(false)} onToast={(t) => showToast(t)} />}
      {adding && <AddModal preset={adding} onClose={() => setAdding(null)}
                           onDone={(msg, id) => showToast(msg, id ? { label: "열기", run: () => router.push(`${path}?task=${id}`, { scroll: false }) } : undefined)} />}
      {toast}
    </div>
  );
}
