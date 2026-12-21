"use client";

// 링크 고르기(2026-12 3차) — 주소 묻는 창(window.prompt) 대신. 문서 · 업무 · 회의를 이름으로 찾아 걸고, 바깥 주소도 붙인다.
// 찾기는 앱 전체 검색(/api/search)을 그대로 쓴다 — 그 화면에서 볼 수 있는 것만 나온다(남의 개인 업무 · 나만 보기 문서 X).
import { useEffect, useRef, useState } from "react";

export interface LinkHit { kind: "doc" | "task" | "meeting" | "url" | "unlink"; title: string; meta: string; href: string }
const KIND: Record<LinkHit["kind"], string> = { doc: "문서", task: "업무", meeting: "회의", url: "주소", unlink: "" };

/** 검색 결과의 갈 곳 → 문서 안에서 눌러도 되는 주소(업무는 어느 화면에서 열든 같은 서랍) */
const hrefOf = (h: { kind: string; id: number; href: string }) => (h.kind === "task" ? `/v3/tasks?task=${h.id}` : h.href);
const urlLike = (t: string) => /^(https?:\/\/|www\.)\S+$/i.test(t) || /^[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/i.test(t);

export default function LinkPick({ at, hasLink, onPick, onClose }: {
  /** 띄울 자리(화면 좌표) */
  at: { left: number; top: number };
  hasLink: boolean;
  onPick: (h: LinkHit) => void;
  onClose: () => void;
}) {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<LinkHit[]>([]);
  const [i, setI] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const t = q.trim();
    if (urlLike(t)) { setHits([]); return; }
    const h = setTimeout(async () => {
      try {
        const r = await fetch(`/api/search?q=${encodeURIComponent(t)}`, { cache: "no-store" });
        const j = (await r.json()) as { hits?: { kind: string; id: number; title: string; meta: string; href: string }[] };
        setHits((j.hits ?? []).filter((x) => x.kind === "doc" || x.kind === "task" || x.kind === "meeting")
          .map((x) => ({ kind: x.kind as LinkHit["kind"], title: x.title, meta: x.meta, href: hrefOf(x) })));
      } catch { setHits([]); }
    }, t ? 200 : 0);
    return () => clearTimeout(h);
  }, [q]);
  useEffect(() => {
    const down = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) onClose(); };
    document.addEventListener("mousedown", down);
    return () => document.removeEventListener("mousedown", down);
  }, [onClose]);
  const t = q.trim();
  const opts: LinkHit[] = [
    ...(urlLike(t) ? [{ kind: "url" as const, title: t, meta: "바깥 주소", href: /^https?:\/\//i.test(t) ? t : `https://${t}` }] : []),
    ...hits,
    ...(hasLink ? [{ kind: "unlink" as const, title: "링크 빼기", meta: "", href: "" }] : []),
  ];
  useEffect(() => setI(0), [hits.length, t]);
  const left = Math.max(8, Math.min(at.left, (typeof window === "undefined" ? 1200 : window.innerWidth) - 340));
  return (
    <div ref={box} className="dc-lpick" style={{ left, top: at.top }} role="dialog" aria-label="링크 걸기">
      <input autoFocus className="ed-input" value={q} placeholder="문서 · 업무 · 회의 이름, 또는 주소" aria-label="링크 찾기"
             onChange={(e) => setQ(e.target.value)}
             onKeyDown={(e) => {
               if (e.key === "Escape") { e.preventDefault(); onClose(); }
               else if (e.key === "ArrowDown") { e.preventDefault(); setI((x) => (x + 1) % Math.max(1, opts.length)); }
               else if (e.key === "ArrowUp") { e.preventDefault(); setI((x) => (x - 1 + opts.length) % Math.max(1, opts.length)); }
               else if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); if (opts[i]) onPick(opts[i]); }
             }} />
      <div className="ls" role="listbox">
        {!t && <small className="cap">최근</small>}
        {opts.map((o, n) => (
          <button key={`${o.kind}${o.href}${n}`} type="button" role="option" aria-selected={n === i} className={`${n === i ? "on" : ""}${o.kind === "unlink" ? " rm" : ""}`}
                  onMouseEnter={() => setI(n)} onMouseDown={(e) => { e.preventDefault(); onPick(o); }}>
            {o.kind !== "unlink" && <em>{KIND[o.kind]}</em>}<b>{o.title}</b>{o.meta && <small>{o.meta}</small>}
          </button>
        ))}
        {t && !opts.length && <div className="none">맞는 것이 없습니다 · 주소를 붙여 넣어도 됩니다</div>}
      </div>
    </div>
  );
}
