"use client";

// 문서 틀 — 왼쪽 페이지 나무(찾기 · 새 페이지 · 새 표 · 휴지통) + 오른쪽 본문.
// 나무는 페이지를 옮겨 다녀도 그대로 남는다(app/v3/docs/layout.tsx).
import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { api } from "../ui";
import { DOCS_CHANGED, emitDocs, pageIcon, pageName, when, type DocNode } from "./shared";

const OPEN_KEY = "docs:open";

export default function DocsShell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const path = usePathname() ?? "";
  const cur = Number(path.match(/\/v3\/docs\/(\d+)/)?.[1] ?? 0);
  const [pages, setPages] = useState<DocNode[] | null>(null);
  const [write, setWrite] = useState(false);
  const [open, setOpen] = useState<Set<number>>(new Set());
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<(DocNode & { snippet: string })[] | null>(null);
  const [side, setSide] = useState(false);   // 좁은 화면에서 목록 펼침
  const [err, setErr] = useState("");

  const load = useCallback(async () => {
    try { const d = await api<{ pages: DocNode[]; me: { write: boolean } }>("/api/ed/docs"); setPages(d.pages); setWrite(d.me.write); }
    catch (e) { setErr(e instanceof Error ? e.message : "불러오지 못했습니다"); }
  }, []);
  useEffect(() => { void load(); window.addEventListener(DOCS_CHANGED, load); return () => window.removeEventListener(DOCS_CHANGED, load); }, [load]);
  useEffect(() => { try { setOpen(new Set(JSON.parse(localStorage.getItem(OPEN_KEY) ?? "[]"))); } catch { /* 기억 없음 */ } }, []);
  const toggle = (id: number) => setOpen((s) => {
    const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id);
    try { localStorage.setItem(OPEN_KEY, JSON.stringify(Array.from(n))); } catch { /* 기억 못 해도 된다 */ }
    return n;
  });
  // 지금 페이지의 위 페이지들은 펼쳐 둔다
  useEffect(() => {
    if (!pages || !cur) return;
    const byId = new Map(pages.map((p) => [p.id, p]));
    const up: number[] = [];
    for (let p = byId.get(cur); p?.parentId; p = byId.get(p.parentId)) up.push(p.parentId);
    if (up.some((id) => !open.has(id))) setOpen((s) => new Set([...Array.from(s), ...up]));
    setSide(false);
  }, [cur, pages]); // eslint-disable-line react-hooks/exhaustive-deps
  // 찾기 — 잠깐 멈추면
  useEffect(() => {
    const t = q.trim();
    if (!t) { setHits(null); return; }
    const h = setTimeout(async () => { try { setHits((await api<{ results: (DocNode & { snippet: string })[] }>(`/api/ed/docs?q=${encodeURIComponent(t)}`)).results); } catch { setHits([]); } }, 250);
    return () => clearTimeout(h);
  }, [q]);

  const kids = useMemo(() => {
    const m = new Map<number | null, DocNode[]>();
    const ids = new Set((pages ?? []).map((p) => p.id));
    for (const p of pages ?? []) {
      const k = p.parentId && ids.has(p.parentId) ? p.parentId : null;   // 위 페이지를 못 보면 맨 위에
      m.set(k, [...(m.get(k) ?? []), p]);
    }
    return m;
  }, [pages]);

  const make = async (kind: "page" | "db", parentId: number | null) => {
    try {
      const { id } = await api<{ id: number }>("/api/ed/docs", { method: "POST", body: { kind, parentId } });
      if (parentId) setOpen((s) => new Set([...Array.from(s), parentId]));
      emitDocs(); router.push(`/v3/docs/${id}`);
    } catch (e) { setErr(e instanceof Error ? e.message : "만들지 못했습니다"); }
  };

  // 그리는 함수(안쪽 컴포넌트로 두면 그릴 때마다 나무 전체가 새로 붙는다)
  const row = (p: DocNode, depth: number): React.ReactNode => {
    const ch = kids.get(p.id) ?? [];
    const isOpen = open.has(p.id);
    return (
      <Fragment key={p.id}>
        <div className={`dc-node${cur === p.id ? " on" : ""}`} style={{ paddingLeft: 6 + depth * 14 }}>
          <button type="button" className={`cv${ch.length ? "" : " leaf"}`} aria-label={isOpen ? "접기" : "펼치기"} onClick={() => toggle(p.id)}>{ch.length ? (isOpen ? "▾" : "▸") : "·"}</button>
          <Link href={`/v3/docs/${p.id}`} className="nm" title={pageName(p)}>
            <i>{pageIcon(p)}</i><span>{pageName(p)}</span>{p.visibility === "private" && <em>나만</em>}
          </Link>
          {write && <button type="button" className="add" title="아래에 새 페이지" aria-label="아래에 새 페이지" onClick={() => void make("page", p.id)}>+</button>}
        </div>
        {isOpen && ch.map((c) => row(c, depth + 1))}
      </Fragment>
    );
  };

  const roots = kids.get(null) ?? [];
  return (
    <div className={`dc-shell${side ? " side-open" : ""}`}>
      <aside className="dc-side" aria-label="페이지 목록">
        <div className="dc-side-h">
          <Link href="/v3/docs" className="dc-home">문서</Link>
          <button type="button" className="dc-side-x" onClick={() => setSide(false)} aria-label="목록 닫기">✕</button>
        </div>
        <input className="ed-input dc-find" value={q} onChange={(e) => setQ(e.target.value)} placeholder="찾기 (제목 · 내용 · 표)" aria-label="문서 찾기" />
        {write && (
          <div className="dc-new">
            <button type="button" onClick={() => void make("page", null)}>+ 새 페이지</button>
            <button type="button" onClick={() => void make("db", null)}>+ 새 표</button>
          </div>
        )}
        <nav className="dc-tree">
          {hits ? (
            hits.length ? hits.map((h) => (
              <Link key={h.id} href={`/v3/docs/${h.id}`} className={`dc-hit${cur === h.id ? " on" : ""}`} onClick={() => setQ("")}>
                <b><i>{pageIcon(h)}</i>{pageName(h)}</b>{h.snippet && <small>…{h.snippet}…</small>}
              </Link>
            )) : <div className="dc-none">찾는 문서가 없습니다</div>
          ) : !pages ? <div className="dc-none">{err || "불러오는 중"}</div>
            : roots.length ? roots.map((p) => row(p, 0))
            : <div className="dc-none">아직 페이지가 없습니다</div>}
        </nav>
        <Link href="/v3/docs/trash" className={`dc-trash-l${path.endsWith("/trash") ? " on" : ""}`}>휴지통</Link>
      </aside>
      <div className="dc-scrim" onClick={() => setSide(false)} />
      <section className="dc-main">
        <button type="button" className="dc-side-btn" onClick={() => setSide(true)}>☰ 페이지 목록</button>
        {children}
      </section>
    </div>
  );
}

/** 문서 첫 화면 — 최근에 고친 페이지 · 만들기 · 쓰는 법 */
export function DocsHome() {
  const router = useRouter();
  const [pages, setPages] = useState<DocNode[] | null>(null);
  const [write, setWrite] = useState(false);
  const load = useCallback(async () => {
    try { const d = await api<{ pages: DocNode[]; me: { write: boolean } }>("/api/ed/docs"); setPages(d.pages); setWrite(d.me.write); } catch { setPages([]); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const make = async (kind: "page" | "db") => {
    const { id } = await api<{ id: number }>("/api/ed/docs", { method: "POST", body: { kind } });
    emitDocs(); router.push(`/v3/docs/${id}`);
  };
  const recent = [...(pages ?? [])].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 12);
  return (
    <div className="dc-home-p">
      <h1 className="ed-h1">문서</h1>
      <p className="dc-lead">회의 정리 · 업무 기록 · 자료 표를 한곳에. 노션처럼 쓰고, 구글 시트처럼 표를 채웁니다.</p>
      {write && (
        <div className="dc-start">
          <button type="button" onClick={() => void make("page")}><b>📄 새 페이지</b><small>글 · 제목 · 목록 · 할 일 · 표</small></button>
          <button type="button" onClick={() => void make("db")}><b>▦ 새 표</b><small>열 종류를 고르는 데이터베이스 · 구글 시트 붙여넣기</small></button>
        </div>
      )}
      <h2 className="dc-h2">최근에 고친 페이지</h2>
      {!pages ? <div className="dc-none">불러오는 중</div> : recent.length === 0 ? <div className="dc-none">아직 페이지가 없습니다. 위에서 하나 만들어 보세요.</div> : (
        <div className="dc-recent">
          {recent.map((p) => (
            <Link key={p.id} href={`/v3/docs/${p.id}`}>
              <i>{pageIcon(p)}</i><b>{pageName(p)}</b><small>{when(p.updatedAt)}{p.updatedByName ? ` · ${p.updatedByName}` : ""}</small>
            </Link>
          ))}
        </div>
      )}
      <h2 className="dc-h2">쓰는 법</h2>
      <ul className="dc-tips">
        <li>빈 줄에서 <kbd>/</kbd> 를 누르면 제목 · 목록 · 할 일 · 표 · 하위 페이지를 고를 수 있습니다.</li>
        <li><kbd>#</kbd> 띄어쓰기는 제목, <kbd>-</kbd> 는 목록, <kbd>[]</kbd> 는 할 일, <kbd>&gt;</kbd> 는 인용입니다.</li>
        <li>글자를 고르면 굵게 · 형광 · 링크 메뉴가 뜹니다. 쓰는 대로 저장됩니다.</li>
        <li>표 페이지에 구글 시트 · 엑셀에서 복사한 칸을 붙여 넣으면 줄이 들어옵니다. CSV 가져오기 · 엑셀 내려받기도 됩니다.</li>
        <li>노션 · 구글 문서에서 복사한 글은 제목 · 목록 모양 그대로 붙습니다.</li>
      </ul>
    </div>
  );
}
