"use client";

// 공통 부품 — 세그먼트 · 체크박스 · 드로어 · 팝오버 · 토스트 · 바로가기 키 (DESIGN.md 3.5).
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { createRoot } from "react-dom/client";

export function Seg<T extends string>({ value, options, onChange, full, className }: {
  value: T; options: { v: T; label: React.ReactNode; n?: number }[]; onChange: (v: T) => void; full?: boolean; className?: string;
}) {
  return (
    <div className={`ed-seg${full ? " full" : ""}${className ? ` ${className}` : ""}`} role="tablist">
      {options.map((o) => (
        <button key={o.v} type="button" role="tab" aria-selected={o.v === value} className={o.v === value ? "on" : undefined} onClick={() => onChange(o.v)}>
          {o.label}{o.n !== undefined && <small>{o.n}</small>}
        </button>
      ))}
    </div>
  );
}

export function Check({ on, onClick, tone = "green", size, label }: { on: boolean; onClick?: () => void; tone?: "green" | "accent"; size?: "sm"; label?: string }) {
  return (
    <button type="button" aria-pressed={on} aria-label={label ?? (on ? "완료 취소" : "완료")}
            className={`ed-check${on ? (tone === "accent" ? " sel" : " on") : ""}${size ? ` ${size}` : ""}`}
            onClick={(e) => { e.stopPropagation(); onClick?.(); }}>{on ? "✓" : ""}</button>
  );
}

/** 오른쪽 드로어 — scrim + blur, Esc · 바깥 클릭으로 닫힌다 */
export function Drawer({ onClose, width = 460, children, label }: { onClose: () => void; width?: number; children: React.ReactNode; label?: string }) {
  const [host, setHost] = useState<HTMLElement | null>(null);
  useEffect(() => { setHost(document.body); }, []);
  useEffect(() => {
    // 안쪽 입력칸이 Esc 를 먼저 썼으면(preventDefault) 드로어는 그대로 둔다
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !e.defaultPrevented) onClose(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  if (!host) return null;
  return createPortal(
    <>
      <div className="ed-scrim" onClick={onClose} />
      <aside className="ed-drawer" style={{ width }} role="dialog" aria-modal="true" aria-label={label}>{children}</aside>
    </>, host);
}

/** 가운데 창 — 등록처럼 한 번에 여러 칸을 채울 때. scrim + blur, Esc · 바깥 클릭으로 닫힌다 */
export function Modal({ onClose, width = 520, children, label }: { onClose: () => void; width?: number; children: React.ReactNode; label?: string }) {
  const [host, setHost] = useState<HTMLElement | null>(null);
  useEffect(() => { setHost(document.body); }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !e.defaultPrevented) onClose(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  if (!host) return null;
  return createPortal(
    <>
      <div className="ed-scrim" onClick={onClose} />
      <div className="ed-modal" style={{ width }} role="dialog" aria-modal="true" aria-label={label}>{children}</div>
    </>, host);
}

/** 바깥을 누르거나 Esc 면 닫히는 팝오버 상태 */
export function usePop<K extends string>(): [K | null, (k: K | null) => void, React.RefObject<HTMLDivElement>] {
  const [open, setOpen] = useState<K | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(null); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(null); };
    document.addEventListener("mousedown", onDown); document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open]);
  return [open, setOpen, ref];
}

/** 한 번 뜨는 알림 줄(되돌리기 등). 되돌리기가 붙으면 5초 */
export function useToast(): [React.ReactNode, (text: string, action?: { label: string; run: () => void }) => void] {
  const [t, setT] = useState<{ text: string; action?: { label: string; run: () => void }; k: number } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const show = useCallback((text: string, action?: { label: string; run: () => void }) => {
    clearTimeout(timer.current);
    setT({ text, action, k: Date.now() });
    timer.current = setTimeout(() => setT(null), action ? 5000 : 4200);
  }, []);
  const node = t ? (
    <div className="ed-toast" key={t.k} role="status">
      {t.text}
      {t.action && <button type="button" onClick={() => { t.action!.run(); setT(null); }}>{t.action.label}</button>}
    </div>
  ) : null;
  return [node, show];
}

/**
 * 화면이 닫혀도 남는 알림 줄 — 드로어에서 지우고 드로어가 닫힌 뒤에도 「되돌리기」가 보여야 할 때.
 * 화면 밖(body)에 따로 그리고 5초 뒤 스스로 치운다. 한 번에 하나만.
 */
let flashHost: { el: HTMLDivElement; root: ReturnType<typeof createRoot>; timer?: ReturnType<typeof setTimeout> } | null = null;
export function flashToast(text: string, action?: { label: string; run: () => void }, ms = 5000) {
  if (typeof document === "undefined") return;
  if (!flashHost) { const el = document.createElement("div"); document.body.appendChild(el); flashHost = { el, root: createRoot(el) }; }
  const h = flashHost;
  clearTimeout(h.timer);
  const close = () => h.root.render(null);
  h.root.render(
    <div className="ed-toast" key={Date.now()} role="status">
      {text}
      {action && <button type="button" onClick={() => { close(); action.run(); }}>{action.label}</button>}
    </div>,
  );
  h.timer = setTimeout(close, ms);
}

/** 글자를 쓰는 중인가 — 바로가기 키는 이때 쉰다 */
const typing = (el: EventTarget | null) => {
  const e = el as HTMLElement | null;
  return !!e && (e.tagName === "INPUT" || e.tagName === "TEXTAREA" || e.tagName === "SELECT" || e.isContentEditable);
};
/**
 * 업무 화면 바로가기 — N 새 업무 칸 · / 검색 칸 (점검 2026-12). 업무 화면에서만 건다.
 * 글을 쓰는 중이거나 창 · 드로어가 떠 있으면, ⌘ · Ctrl · Alt 와 함께 누르면 무시한다.
 */
export function useTaskKeys(keys: { n?: () => void; slash?: () => void }) {
  const ref = useRef(keys); ref.current = keys;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.isComposing || typing(e.target)) return;
      if (document.querySelector(".ed-drawer, .ed-modal, [role=dialog]")) return;
      const k = e.key.toLowerCase();
      if ((k === "n" || k === "ㅜ") && ref.current.n) { e.preventDefault(); ref.current.n(); }
      else if (e.key === "/" && ref.current.slash) { e.preventDefault(); ref.current.slash(); }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
}

/**
 * 모든 화면이 쓰는 「데이터가 바뀌었다」 신호 — 드로어에서 고치면 목록이 다시 읽는다.
 * 업무 몇 건만 바뀌었으면 `taskIds` 를 싣는다 — 업무 목록은 그 건만 다시 받는다(점검 2026-12: 3000건을 다시 받지 않게).
 */
export interface Changed { taskIds?: number[] }
export function emitChanged(d?: Changed) { window.dispatchEvent(new CustomEvent<Changed>("ed:changed", { detail: d ?? {} })); }
export function useOnChanged(fn: (d: Changed) => void) {
  const ref = useRef(fn); ref.current = fn;
  useEffect(() => {
    const h = (e: Event) => ref.current((e as CustomEvent<Changed>).detail ?? {});
    window.addEventListener("ed:changed", h);
    return () => window.removeEventListener("ed:changed", h);
  }, []);
}

export async function api<T = unknown>(url: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const r = await fetch(url, {
    method: init?.method ?? "GET", cache: "no-store",
    headers: init?.body !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((d as { error?: string }).error ?? `요청 실패 (${r.status})`);
  return d as T;
}
