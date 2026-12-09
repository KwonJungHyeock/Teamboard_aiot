"use client";

// 공통 프레임 — 배경 레이어 · 상단 메뉴바(로고 · 캡슐 메뉴 · 테마 · 계정) · LIVE 티커 (DESIGN.md 3장).
// 업무 상세 드로어도 여기서 띄운다: 어느 화면이든 주소에 `?task=ID` 가 붙으면 열린다.
import Link from "next/link";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { MENU, menuOn, PORTAL_URL } from "@/lib/v3/nine";
import { V3_BASE } from "@/lib/v3/routes";
import { DENIED_PARAM, deniedReason } from "@/lib/denied";
import { ago, initial } from "@/lib/ed/core";
import { KIND_LABEL, type ActivityKind } from "@/lib/activity-kinds";
import TaskDrawer from "./TaskDrawer";
import Agent from "./Agent";
import { Drawer } from "./ui";

export interface FrameUser { id: number; name: string; roleLabel: string; lead: boolean; admin: boolean; mustChange?: boolean }

export function useTheme(): [string, () => void] {
  const [theme, setTheme] = useState("light");
  useEffect(() => { setTheme(document.documentElement.dataset.theme === "dark" ? "dark" : "light"); }, []);
  const toggle = useCallback(() => {
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem("eduino-theme", next); } catch { /* 저장 못 해도 이 화면은 바뀐다 */ }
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

/** 사내포털 바로가기 — 새 탭. 좁은 화면에서는 아이콘만 */
function PortalLink() {
  return (
    <a className="ed-portal" href={PORTAL_URL} target="_blank" rel="noopener noreferrer" title="사내포털 바로가기 (새 탭)" aria-label="사내포털 바로가기 (새 탭)">
      <svg className="bd" viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
        <rect x="3.5" y="2.5" width="9" height="15" rx="1.4" fill="none" stroke="currentColor" strokeWidth="1.6" />
        <path d="M12.5 8h3a1 1 0 0 1 1 1v8.5h-4" fill="none" stroke="currentColor" strokeWidth="1.6" />
        <path d="M6.5 6h3M6.5 9h3M6.5 12h3M7.5 17.5v-2.5h1v2.5" stroke="currentColor" strokeWidth="1.4" fill="none" />
      </svg>
      <span className="lb">사내포털 바로가기</span>
      <svg className="ex" viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
        <path d="M9 3h4v4M13 3 7.5 8.5M12 9.5V12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h2.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </a>
  );
}

export function ThemePill() {
  const [theme, toggle] = useTheme();
  return <button type="button" className="ed-pill" title="테마" onClick={toggle}>{theme === "dark" ? "라이트" : "다크"}</button>;
}

interface Note { id: number; kind: ActivityKind; refType: string; refId: number | null; snippet: string; read: boolean; bundleCount: number; actorName: string | null; createdAt: string }

function Account({ user }: { user: FrameUser }) {
  const router = useRouter();
  const box = useRef<HTMLDetailsElement>(null);
  const [unread, setUnread] = useState(0);
  const [notes, setNotes] = useState<Note[] | null>(null);
  const load = useCallback(async () => {
    const r = await fetch("/api/notifications", { cache: "no-store" }).catch(() => null);
    if (!r?.ok) return;
    const d = await r.json();
    setUnread(d.unread ?? 0);
    return (d.items ?? []).slice(0, 40) as Note[];
  }, []);
  useEffect(() => {
    void load();
    const t = setInterval(() => { if (document.visibilityState === "visible") void load(); }, 60000);
    return () => clearInterval(t);
  }, [load]);
  useEffect(() => {
    const onDown = (e: MouseEvent) => { if (box.current?.open && !box.current.contains(e.target as Node)) box.current.open = false; };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && box.current) box.current.open = false; };
    document.addEventListener("mousedown", onDown); document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey); };
  }, []);
  const close = () => { if (box.current) box.current.open = false; };
  const openNotes = async () => { close(); setNotes((await load()) ?? []); };
  const mark = (body: unknown) => fetch("/api/notifications", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
  const go = async (n: Note) => {
    if (!n.read) await mark({ id: n.id, action: "read" });
    setNotes(null); void load();
    if (n.refType === "task" && n.refId) router.push(`${V3_BASE}/my?task=${n.refId}`);
    else if (n.refType === "monthly_report" && n.refId) router.push(`${V3_BASE}/report?r=${n.refId}`);
    else if (n.refType === "person" && n.refId) router.push(`${V3_BASE}/people/${n.refId}`);
    else if (n.refType === "worklog") router.push(`${V3_BASE}/log`);
    else if (n.refType === "stats") router.push(`${V3_BASE}/stats`);
    else if (n.refType === "request") router.push(`${V3_BASE}/requests`);
  };
  return (
    <>
      <details className="ed-acct" ref={box}>
        <summary>
          <span className="ed-av">{initial(user.name)}{unread > 0 && <i className="nd" />}</span>
          <span className="nm">{user.name}</span><span className="cv">▼</span>
        </summary>
        <div className="ed-menu">
          <div className="pf">
            <span className="ed-av lg">{initial(user.name)}</span>
            <div style={{ minWidth: 0 }}><b>{user.name}</b><small>{user.roleLabel}</small></div>
          </div>
          <hr />
          <button type="button" onClick={() => void openNotes()}>알림{unread > 0 && <span className="cnt">{unread > 99 ? "99+" : unread}</span>}</button>
          <Link href={`${V3_BASE}/me`} onClick={close}>내 정보</Link>
          {user.admin && <Link href={`${V3_BASE}/members`} onClick={close}>구성원 관리</Link>}
          <Link href={`${V3_BASE}/me#push`} onClick={close}>알림 설정</Link>
          {user.lead && <Link href={`${V3_BASE}/settings`} onClick={close}>설정</Link>}
          <hr />
          <a className="out" href="/api/auth/logout">로그아웃</a>
        </div>
      </details>
      {notes && (
        <Drawer onClose={() => setNotes(null)} width={420}>
          <div className="dh">
            <div style={{ flex: 1, fontSize: 20, fontWeight: 700 }}>알림</div>
            {unread > 0 && <button type="button" className="ed-btn sm" onClick={async () => { await mark({ all: true }); setNotes((await load()) ?? []); }}>모두 읽음</button>}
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
        </Drawer>
      )}
    </>
  );
}

interface Tick { id: number; who: string | null; message: string; at: string }
/** LIVE 티커 — 최신 활동 1줄. 20초마다 묻고, 바뀌면 tickIn */
function LiveTicker() {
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
  if (!t) return <footer className="ed-live"><span>LIVE</span><div /></footer>;
  // 「권정혁이(가) 업무 완료 — "…"」 → 이름(굵게) + 나머지
  const name = t.who ?? "";
  let rest = t.message;
  if (name && rest.startsWith(name)) rest = rest.slice(name.length).replace(/^이\(가\)\s*/, "").replace(/^(이|가)\s+/, "");
  return (
    <footer className="ed-live">
      <span>LIVE</span>
      <div key={t.id}>{name && <b>{name}</b>}{rest}<small>{ago(t.at)}</small></div>
    </footer>
  );
}

/** 권한 없는 화면에서 돌아왔을 때 — 그 이유 한 줄(lib/denied). 닫을 때까지 남고, 닫으면 주소에서도 뺀다 */
function DeniedToast() {
  const sp = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  const reason = deniedReason(sp.toString());
  if (!reason) return null;
  const close = () => {
    const q = new URLSearchParams(sp.toString()); q.delete(DENIED_PARAM);
    router.replace(q.toString() ? `${path}?${q}` : path, { scroll: false });
  };
  return <div className="ed-toast dnote" role="status">{reason}<button type="button" className="dnote-x" onClick={close} aria-label="닫기">✕</button></div>;
}

/** 받은 요청 중 대기 — 「업무」 메뉴와 「업무 요청」 탭에 숫자. 화면을 옮기거나 바뀌면 다시 묻는다 */
function useRequestCount(path: string): number {
  const [n, setN] = useState(0);
  useEffect(() => {
    let alive = true;
    const load = async () => {
      const r = await fetch("/api/ed/requests?count=1", { cache: "no-store" }).catch(() => null);
      if (r?.ok && alive) setN((await r.json()).pending ?? 0);
    };
    void load();
    const iv = setInterval(() => { if (document.visibilityState === "visible") void load(); }, 60000);
    window.addEventListener("ed:changed", load);
    return () => { alive = false; clearInterval(iv); window.removeEventListener("ed:changed", load); };
  }, [path]);
  return n;
}
const Cnt = ({ n }: { n: number }) => (n > 0 ? <i className="ed-cnt" aria-label={`새 요청 ${n}건`}>{n > 99 ? "99+" : n}</i> : null);

function DrawerHost() {
  const sp = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  const id = Number(sp.get("task"));
  if (!Number.isInteger(id) || id <= 0) return null;
  const close = () => {
    const q = new URLSearchParams(sp.toString()); q.delete("task");
    router.replace(q.toString() ? `${path}?${q}` : path, { scroll: false });
  };
  return <TaskDrawer key={id} id={id} onClose={close} />;
}

export default function Frame({ user, children }: { user: FrameUser; children: React.ReactNode }) {
  const path = usePathname() ?? "";
  // 긴 문서형 화면은 페이지 전체가 스크롤된다
  const scroll = [`${V3_BASE}/stats`, `${V3_BASE}/people`, `${V3_BASE}/tidy`, `${V3_BASE}/requests`, `${V3_BASE}/consult`].some((p) => path.startsWith(p));
  const reqN = useRequestCount(path);
  // 하위 탭 줄 — 업무 · 보고 · 더보기 묶음 안에서 화면을 옮긴다(2026-10 팀 피드백 2차)
  const group = MENU.find((m) => m.tabs && menuOn(path, m.match));
  const subTabs = (group?.tabs ?? []).filter((t) => !t.lead || user.lead);
  useEffect(() => { document.body.classList.toggle("ed-scroll-page", scroll); }, [scroll]);
  // 좁은 화면에서 메뉴 캡슐이 가로로 밀릴 때 — 지금 화면의 메뉴가 보이게 당겨 둔다
  const nav = useRef<HTMLElement>(null);
  useEffect(() => {
    const on = nav.current?.querySelector<HTMLElement>("a.on");
    if (on && nav.current && nav.current.scrollWidth > nav.current.clientWidth) {
      nav.current.scrollLeft = on.offsetLeft - (nav.current.clientWidth - on.offsetWidth) / 2;
    }
  }, [path]);
  return (
    <div className={`ed-app${scroll ? " scroll" : ""}`}>
      <Backdrop />
      <header className="ed-top">
        <Link href={`${V3_BASE}/calendar`} className="ed-logo" aria-label="홈으로">
          <img className="lt" src="/brand/ed-mark.png" alt="" /><img className="dk" src="/brand/ed-mark-dark.png" alt="" />
          <b><span>통합업무관리</span><span>AI 로봇 플랫폼팀</span></b>
        </Link>
        <nav className="ed-nav" aria-label="메뉴" ref={nav}>
          {MENU.filter((m) => !m.lead || user.lead).map((m) => {
            const on = menuOn(path, m.match);
            return <Link key={m.label} href={m.href} className={on ? "on" : undefined} aria-current={on ? "page" : undefined}>{m.label}{m.tabs?.some((t) => t.count === "requests") && !on && <Cnt n={reqN} />}</Link>;
          })}
        </nav>
        <div className="ed-right"><PortalLink /><Agent /><ThemePill /><Account user={user} /></div>
      </header>
      {user.mustChange && <div className="ed-pwnote" role="status">임시 비밀번호로 들어왔습니다. 아래 <b>비밀번호</b>에서 새 비밀번호로 바꿔 주세요.</div>}
      <main className="ed-main">{subTabs.length > 0 && (
        <nav className="ed-sub" aria-label={`${group!.label} 하위 메뉴`}>
          {subTabs.map((t) => {
            const on = menuOn(path, t.match);
            return <Link key={t.href} href={t.href} className={on ? "on" : undefined} aria-current={on ? "page" : undefined}>{t.label}{t.count === "requests" && <Cnt n={reqN} />}</Link>;
          })}
        </nav>
      )}{children}</main>
      <LiveTicker />
      <Suspense fallback={null}><DrawerHost /><DeniedToast /></Suspense>
    </div>
  );
}
