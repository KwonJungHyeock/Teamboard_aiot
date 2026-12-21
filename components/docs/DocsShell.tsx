"use client";

// 문서 틀 — 왼쪽 페이지 나무(찾기 · 새 페이지 · 휴지통) + 오른쪽 본문.
// 표 이름은 둘만: 「간단한 표」(글 사이 작은 표) · 「시트」(열 종류 · 정렬 · 엑셀 붙여넣기). 만들기 실패는 「다시 시도」
// 나무는 페이지를 옮겨 다녀도 그대로 남는다(app/v3/docs/layout.tsx).
import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { api, usePop, useToast } from "@/components/common/ui";
import { DOCS_CHANGED, docKind, emitDocs, FAV_CHANGED, favs, pageName, TPL_LIST, when, type DocNode } from "./shared";
import { DocMark } from "./mark";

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
  const [favIds, setFavIds] = useState<number[]>([]);
  const [toast, show] = useToast();
  useEffect(() => { const f = () => setFavIds(favs()); f(); window.addEventListener(FAV_CHANGED, f); return () => window.removeEventListener(FAV_CHANGED, f); }, []);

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
    } catch (e) {
      show(`만들지 못했습니다${e instanceof Error && e.message ? ` · ${e.message}` : ""}`, { label: "다시 시도", run: () => void make(kind, parentId) });
    }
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
            <DocMark n={p} /><span>{pageName(p)}</span>{p.visibility === "private" && <em>나만</em>}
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
        <input className="ed-input dc-find" value={q} onChange={(e) => setQ(e.target.value)} placeholder="찾기 (제목 · 내용 · 시트)" aria-label="문서 찾기" />
        {write && (
          <div className="dc-new">
            <button type="button" onClick={() => void make("page", null)}>+ 새 페이지</button>
          </div>
        )}
        <nav className="dc-tree">
          {hits ? (
            hits.length ? hits.map((h) => (
              <Link key={h.id} href={`/v3/docs/${h.id}`} className={`dc-hit${cur === h.id ? " on" : ""}`} onClick={() => setQ("")}>
                <b><DocMark n={h} />{pageName(h)}</b>{h.snippet && <small>…{h.snippet}…</small>}
              </Link>
            )) : <div className="dc-none">찾는 문서가 없습니다</div>
          ) : !pages ? <div className="dc-none">{err || "불러오는 중"}</div>
            : <>
              {pages.some((p) => favIds.includes(p.id)) && (
                <div className="dc-favs">
                  <small>즐겨찾기</small>
                  {pages.filter((p) => favIds.includes(p.id)).map((p) => (
                    <Link key={`f${p.id}`} href={`/v3/docs/${p.id}`} className={`dc-fav${cur === p.id ? " on" : ""}`}><DocMark n={p} /><span>{pageName(p)}</span></Link>
                  ))}
                  <small>모든 페이지</small>
                </div>
              )}
              {roots.length ? roots.map((p) => row(p, 0)) : <div className="dc-none">아직 페이지가 없습니다</div>}
            </>}

        </nav>
        <Link href="/v3/docs/trash" className={`dc-trash-l${path.endsWith("/trash") ? " on" : ""}`}>휴지통</Link>
      </aside>
      <div className="dc-scrim" onClick={() => setSide(false)} />
      <section className="dc-main">
        <button type="button" className="dc-side-btn" onClick={() => setSide(true)}>☰ 페이지 목록</button>
        {children}
      </section>
      {toast}
    </div>
  );
}

/** 문서 첫 화면 — 찾기 · 새 문서 · 최근 고친 페이지 한 줄 목록(2026-12 3차: 만들기 격자 · 쓰는 법 글 → 단추 하나 · 툴팁) */
type Filt = "all" | "mt" | "db" | "fav";
const TIPS = [
  "빈 줄에서 / → 넣을 수 있는 것 모두 (「/시트」처럼 이어 쳐서 찾기)",
  "글자를 고르면 굵게 · 형광 · 글자 색 · 링크",
  "# 띄어쓰기 주제 · - 목록 · [] 할 일",
  "링크는 문서 · 업무 · 회의를 이름으로 골라 겁니다",
  "Alt+Shift+↑/↓ 지금 줄 옮기기 · Ctrl+Z 되돌리기",
  "시트에 엑셀 · 구글 시트 칸을 붙여 넣으면 줄이 들어옵니다",
  "지운 페이지는 왼쪽 아래 휴지통에서 되살립니다",
].join("\n");

export function DocsHome() {
  const router = useRouter();
  const [pages, setPages] = useState<DocNode[] | null>(null);
  const [write, setWrite] = useState(false);
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<(DocNode & { snippet: string })[] | null>(null);
  const [filt, setFilt] = useState<Filt>("all");
  const [many, setMany] = useState(false);
  const [favIds, setFavIds] = useState<number[]>([]);
  const [menu, setMenu, menuRef] = usePop<"new">();
  const [toast, show] = useToast();
  const load = useCallback(async () => {
    try { const d = await api<{ pages: DocNode[]; me: { write: boolean } }>("/api/ed/docs"); setPages(d.pages); setWrite(d.me.write); } catch { setPages([]); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { const f = () => setFavIds(favs()); f(); window.addEventListener(FAV_CHANGED, f); return () => window.removeEventListener(FAV_CHANGED, f); }, []);
  useEffect(() => {
    const t = q.trim();
    if (!t) { setHits(null); return; }
    const h = setTimeout(async () => { try { setHits((await api<{ results: (DocNode & { snippet: string })[] }>(`/api/ed/docs?q=${encodeURIComponent(t)}`)).results); } catch { setHits([]); } }, 250);
    return () => clearTimeout(h);
  }, [q]);
  const make = async (kind: "page" | "db", template?: string): Promise<void> => {
    if (busy) return;
    setBusy(true); setMenu(null);
    try {
      const { id } = await api<{ id: number }>("/api/ed/docs", { method: "POST", body: { kind, template } });
      emitDocs(); router.push(`/v3/docs/${id}`);
    } catch (e) {
      show(`만들지 못했습니다${e instanceof Error && e.message ? ` · ${e.message}` : ""}`, { label: "다시 시도", run: () => void make(kind, template) });
    } finally { setBusy(false); }
  };
  const all = pages ?? [];
  const byId = useMemo(() => new Map(all.map((p) => [p.id, p])), [all]);
  // 회의록 묶음 페이지(맨 위 「회의록」)는 목록에서 뺀다 — 아래 회의 페이지만 센다
  const isMt = (p: DocNode) => docKind(p) === "mt" && p.parentId !== null;
  const pick = (f: Filt) => (p: DocNode) => (f === "all" ? !(docKind(p) === "mt" && p.parentId === null) : f === "mt" ? isMt(p) : f === "db" ? p.kind === "db" : favIds.includes(p.id));
  const n = { mt: all.filter(pick("mt")).length, db: all.filter(pick("db")).length, fav: all.filter(pick("fav")).length };
  const list = [...all.filter(pick(filt))].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const shown = many ? list.slice(0, 200) : list.slice(0, 14);
  const up = (p: DocNode) => (p.parentId ? byId.get(p.parentId) : undefined);
  const tabs: [Filt, string, number | null][] = [["all", "최근", null], ["mt", "회의록", n.mt], ["db", "시트", n.db], ["fav", "즐겨찾기", n.fav]];

  return (
    <div className="dc-home-p">
      <div className="dc-hh">
        <h1 className="ed-h1">문서</h1>
        <span className="dc-help" tabIndex={0} title={TIPS} aria-label={`빨리 쓰는 법\n${TIPS}`}>?</span>
        <span style={{ flex: 1 }} />
        {write && (
          <div className="dc-newm" ref={menuRef}>
            <button type="button" className="ed-btn pri" aria-expanded={menu === "new"} disabled={busy} onClick={() => setMenu(menu ? null : "new")}>＋ 새 문서</button>
            {menu === "new" && (
              <div className="ed-menu" role="menu">
                <button type="button" role="menuitem" onClick={() => void make("page")}><b>빈 페이지</b><small>글 · 표 · 이미지</small></button>
                <button type="button" role="menuitem" onClick={() => void make("db")}><b>시트</b><small>열 종류 · 정렬 · 엑셀 붙여넣기</small></button>
                <hr />
                {TPL_LIST.map((t) => (
                  <button key={t.key} type="button" role="menuitem" title={t.desc} onClick={() => void make("page", t.key)}>{t.label}</button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
      <input className="ed-input dc-hfind" value={q} onChange={(e) => setQ(e.target.value)} placeholder="문서 찾기 — 제목 · 내용 · 시트 칸" aria-label="문서 찾기" />
      {hits ? (
        <div className="dc-list">
          <div className="dc-lh"><b>찾은 문서</b><span className="tn">{hits.length}</span><span style={{ flex: 1 }} /><button type="button" onClick={() => setQ("")}>지우기</button></div>
          {hits.length === 0 ? <div className="dc-none">찾는 문서가 없습니다</div> : hits.map((h) => (
            <Link key={h.id} href={`/v3/docs/${h.id}`} className="dc-row">
              <DocMark n={h} /><b>{pageName(h)}</b>{h.snippet ? <span className="sn">…{h.snippet}…</span> : <span className="sn" />}
              <time>{when(h.updatedAt)}</time>
            </Link>
          ))}
        </div>
      ) : (
        <div className="dc-list">
          <div className="dc-filt" role="tablist" aria-label="문서 고르기">
            {tabs.map(([k, label, c]) => (
              <button key={k} type="button" role="tab" aria-selected={filt === k} className={filt === k ? "on" : undefined}
                      onClick={() => { setFilt(k); setMany(false); }}>{label}{c !== null && <span className="tn">{c}</span>}</button>
            ))}
          </div>
          {!pages ? <div className="dc-none">불러오는 중</div>
            : shown.length === 0 ? <div className="dc-none">{filt === "fav" ? "페이지 오른쪽 위 ☆ 로 즐겨찾기" : filt === "mt" ? "회의를 끝내면 여기 남습니다" : "아직 페이지가 없습니다"}</div>
            : shown.map((p) => {
              const u = up(p);
              return (
                <Link key={p.id} href={`/v3/docs/${p.id}`} className="dc-row">
                  <DocMark n={p} /><b>{pageName(p)}</b>
                  <span className="sn">{u ? pageName(u) : ""}{p.visibility === "private" ? `${u ? " · " : ""}나만` : ""}</span>
                  <small>{p.updatedByName ?? ""}</small><time>{when(p.updatedAt)}</time>
                </Link>
              );
            })}
          {list.length > shown.length && <button type="button" className="dc-more-l" onClick={() => setMany(true)}>{list.length - shown.length}개 더 보기</button>}
        </div>
      )}
      {toast}
    </div>
  );
}
