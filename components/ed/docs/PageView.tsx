"use client";

// 문서 한 장 — 아이콘 · 제목 · 본문(편집기) 또는 표. 쓰는 대로 저장한다.
//   저장: 손을 멈추고 0.9초 뒤. 그사이 다른 사람이 먼저 저장했으면 「새로 불러오기」(내 글은 복사해 둘 수 있다)
//   하위 페이지 · 옮기기 · 공개 범위(만든 사람) · 휴지통
//   열어 둔 동안 8초마다 판 번호를 묻는다 — 남이 고쳤고 내 고친 것이 없으면 새로 불러오고, 있으면 저장을 멈춘다.
//   겹치면 「내 글을 사본으로 저장」: 내 글(서식 그대로)을 「(내 사본)」 페이지로 남기고 새로 불러온다
//   만들기 · 되살리기가 실패하면 「만들지 못했습니다 · 다시 시도」
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { Editor as TEditor } from "@tiptap/core";
import type { JSONContent } from "@tiptap/react";
import { api, useToast } from "../ui";
import DocEditor from "./Editor";
import DbView, { type DbRow } from "./DbView";
import type { DocCol } from "@/lib/docs-words";
import { DOCS_CHANGED, emitDocs, favs, ICONS, isEmptyDoc, pageIcon, pageName, toggleFav, TPL_LIST, when, wideOf, setWide, type DocNode } from "./shared";
import { uploadDocFile } from "./upload";

interface Page {
  id: number; parentId: number | null; kind: "page" | "db"; title: string; icon: string; content: JSONContent; schema: DocCol[];
  visibility: "team" | "private"; version: number; createdById: number; createdByName: string | null; updatedByName: string | null;
  createdAt: string; updatedAt: string; active: boolean;
}
type SaveState = "saved" | "dirty" | "saving" | "error" | "conflict";

export default function PageView({ id }: { id: number }) {
  const router = useRouter();
  const [d, setD] = useState<{ page: Page; rows: DbRow[]; crumbs: { id: number; title: string; icon: string }[] } | null>(null);
  const [tree, setTree] = useState<{ pages: DocNode[]; me: { id: number; write: boolean } } | null>(null);
  const [err, setErr] = useState("");
  const [title, setTitle] = useState("");
  const [state, setState] = useState<SaveState>("saved");
  const [conflictBy, setConflictBy] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [menu, setMenu] = useState<"" | "icon" | "more">("");
  const [toast, show] = useToast();
  const [newer, setNewer] = useState<string | null>(null);   // 손대지 않았는데 남이 고친 새 판이 있다(편집 중이라 바로 바꾸지 않음)
  const [copying, setCopying] = useState(false);
  const [loadKey, setLoadKey] = useState(0);
  const [fav, setFav] = useState(false);
  const [wide, setWideS] = useState(false);
  const [typed, setTyped] = useState(false);   // 이 페이지에서 손을 댔는가(템플릿 고르기 감춤)
  useEffect(() => { setFav(favs().includes(id)); setWideS(wideOf(id)); }, [id]);
  const ver = useRef(0);
  const pending = useRef<JSONContent | null>(null);
  const saving = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const editorRef = useRef<TEditor | null>(null);
  const titleRef = useRef<HTMLTextAreaElement>(null);

  const load = useCallback(async () => {
    try {
      const x = await api<{ page: Page; rows: DbRow[]; crumbs: { id: number; title: string; icon: string }[] }>(`/api/ed/docs/${id}`);
      setD(x); setTitle(x.page.title); ver.current = x.page.version; setState("saved"); setConflictBy(null); setNewer(null); setLoadKey((k) => k + 1);
    } catch (e) { setErr(e instanceof Error ? e.message : "불러오지 못했습니다"); }
  }, [id]);
  const loadTree = useCallback(async () => { try { setTree(await api("/api/ed/docs")); } catch { /* 옆 목록이 따로 알린다 */ } }, []);
  useEffect(() => { void load(); void loadTree(); }, [load, loadTree]);
  useEffect(() => { window.addEventListener(DOCS_CHANGED, loadTree); return () => window.removeEventListener(DOCS_CHANGED, loadTree); }, [loadTree]);
  // 제목 칸 높이 — 글에 맞춘다
  useEffect(() => { const t = titleRef.current; if (t) { t.style.height = "auto"; t.style.height = `${t.scrollHeight}px`; } }, [title, d]);

  // ── 본문 저장 ──
  const flush = useCallback(async (keepalive = false) => {
    if (saving.current || !pending.current) return;
    const json = pending.current;
    pending.current = null; saving.current = true; setState("saving");
    try {
      const r = await fetch(`/api/ed/docs/${id}`, { method: "PATCH", keepalive, headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: json, baseVersion: ver.current }) });
      const j = await r.json().catch(() => ({}));
      if (r.status === 409 && j.version) { pending.current = json; setConflictBy(j.updatedByName ?? "다른 사람"); setState("conflict"); return; }
      if (!r.ok) throw new Error(j.error ?? "저장하지 못했습니다");
      ver.current = j.version; setSavedAt(j.updatedAt);
      setState(pending.current ? "dirty" : "saved");
    } catch { if (!pending.current) pending.current = json; setState("error"); }
    finally { saving.current = false; }
    if (pending.current) { clearTimeout(timer.current); timer.current = setTimeout(() => void flush(), 900); }
  }, [id]);
  const onChange = (json: JSONContent) => {
    if (!typed) setTyped(true);
    if (state === "conflict") { pending.current = json; return; }
    pending.current = json; setState("dirty");
    clearTimeout(timer.current); timer.current = setTimeout(() => void flush(), 900);
  };
  // 떠날 때(다른 페이지 · 창 닫기) 남은 것은 바로 보낸다 — 한 번만 건다(값은 ref 로 읽는다)
  const stateRef = useRef(state); stateRef.current = state;
  const flushRef = useRef(flush); flushRef.current = flush;
  useEffect(() => {
    const out = () => { if (pending.current && stateRef.current !== "conflict") void flushRef.current(true); };
    const warn = (e: BeforeUnloadEvent) => { if (pending.current || saving.current) { out(); e.preventDefault(); } };
    window.addEventListener("pagehide", out); window.addEventListener("beforeunload", warn);
    return () => { window.removeEventListener("pagehide", out); window.removeEventListener("beforeunload", warn); clearTimeout(timer.current); out(); };
  }, []);

  // ── 새 판 살피기(본문 페이지 · 보이는 동안 8초마다) ──
  const kind = d?.page.kind; const active = d?.page.active;
  const loadRef = useRef(load); loadRef.current = load;
  useEffect(() => {
    if (kind !== "page" || !active) return;
    let stop = false;
    const tick = async () => {
      if (stop || document.visibilityState !== "visible" || saving.current || stateRef.current === "conflict") return;
      const r = await fetch(`/api/ed/docs/${id}?meta=1`, { cache: "no-store" }).catch(() => null);
      if (!r?.ok || stop) return;
      const m = await r.json().catch(() => null) as { version: number; updatedByName: string | null } | null;
      if (!m || m.version <= ver.current || saving.current) return;
      const by = m.updatedByName ?? "다른 사람";
      if (pending.current) { clearTimeout(timer.current); setConflictBy(by); setState("conflict"); return; }
      if (editorRef.current?.isFocused) { setNewer(by); return; }
      await loadRef.current(); show(`${by} 님이 고친 내용을 불러왔습니다`);
    };
    const t = setInterval(() => void tick(), 8000);
    const vis = () => { if (document.visibilityState === "visible") void tick(); };
    document.addEventListener("visibilitychange", vis);
    return () => { stop = true; clearInterval(t); document.removeEventListener("visibilitychange", vis); };
  }, [id, kind, active, show]);

  // ── 제목 · 아이콘 · 그 밖 ──
  const patch = async (body: Record<string, unknown>, ok?: string) => {
    try { await api(`/api/ed/docs/${id}`, { method: "PATCH", body }); emitDocs(); if (ok) flash(ok); }
    catch (e) { flash(e instanceof Error ? e.message : "저장하지 못했습니다"); }
  };
  const flash = (t: string) => show(t);
  const titleTimer = useRef<ReturnType<typeof setTimeout>>();
  const onTitle = (v: string) => {
    setTitle(v);
    clearTimeout(titleTimer.current);
    titleTimer.current = setTimeout(() => { void patch({ title: v }); setD((x) => (x ? { ...x, page: { ...x.page, title: v } } : x)); }, 600);
  };

  if (err) return <div className="dc-page"><div className="ed-err">{err}</div><Link href="/v3/docs">문서 첫 화면으로</Link></div>;
  if (!d || !tree) return <div className="dc-page"><div className="dc-none">불러오는 중</div></div>;
  const p = d.page;
  const canWrite = tree.me.write && p.active;
  const mine = p.createdById === tree.me.id;
  const children = tree.pages.filter((x) => x.parentId === p.id);
  // 휴지통으로 함께 가는 페이지 수 — 바로 아래만이 아니라 그 아래 전부(서버도 끝까지 옮긴다, lib/docs.ts)
  const descendants = (() => { let n = 0; const st = [p.id]; while (st.length) { const id0 = st.pop(); for (const x of tree.pages) if (x.parentId === id0) { n++; st.push(x.id); } } return n; })();
  // 옮길 곳 — 자기와 자기 아래는 뺀다
  const below = new Set<number>([p.id]);
  for (let grew = true; grew;) { grew = false; for (const x of tree.pages) if (x.parentId && below.has(x.parentId) && !below.has(x.id)) { below.add(x.id); grew = true; } }
  const targets = tree.pages.filter((x) => !below.has(x.id));

  const sub = async (k: "page" | "db" = "page"): Promise<{ id: number; title: string } | null> => {
    try {
      const { id: nid } = await api<{ id: number }>("/api/ed/docs", { method: "POST", body: { kind: k, parentId: p.id } });
      emitDocs();
      return { id: nid, title: "" };
    } catch (e) {
      show(`${k === "db" ? "시트를" : "페이지를"} 만들지 못했습니다${e instanceof Error && e.message ? ` · ${e.message}` : ""}`, { label: "다시 시도", run: () => void subGo(k) });
      return null;
    }
  };
  const subGo = async (k: "page" | "db") => { const s2 = await sub(k); if (s2) router.push(`/v3/docs/${s2.id}`); };
  // 겹쳤을 때 — 내 글(서식 그대로)을 같은 자리에 「(내 사본)」 페이지로 남기고, 이 페이지는 새로 불러온다
  const saveCopy = async () => {
    const json = editorRef.current?.getJSON() ?? pending.current;
    if (!json || copying) return;
    setCopying(true);
    try {
      const r = await api<{ id: number }>("/api/ed/docs", { method: "POST",
        body: { kind: "page", parentId: p.parentId, title: `${(title || "제목 없음").slice(0, 180)} (내 사본)`, icon: p.icon, content: json } });
      pending.current = null; emitDocs();
      await load();
      show("내 글을 사본 페이지로 남기고 새로 불러왔습니다", { label: "사본 열기", run: () => router.push(`/v3/docs/${r.id}`) });
    } catch (e) {
      show(`사본을 만들지 못했습니다${e instanceof Error && e.message ? ` · ${e.message}` : ""}`, { label: "다시 시도", run: () => void saveCopy() });
    } finally { setCopying(false); }
  };
  const reloadMine = async () => {
    const mineText = editorRef.current?.getText() ?? "";
    try { await navigator.clipboard.writeText(mineText); } catch { /* 복사 못 해도 새로 불러온다 */ }
    pending.current = null;
    await load();
    flash("새로 불러왔습니다. 내가 쓰던 글은 복사해 두었습니다(붙여넣기로 되살리기)");
  };
  const trash = async () => {
    if (!window.confirm(`「${pageName(p)}」${descendants ? `와 아래 페이지 ${descendants}개` : ""}를 휴지통으로 옮길까요? 휴지통에서 되살릴 수 있습니다.`)) return;
    try { await api(`/api/ed/docs/${id}`, { method: "DELETE" }); emitDocs(); router.push("/v3/docs"); }
    catch (e) { flash(e instanceof Error ? e.message : "옮기지 못했습니다"); }
  };
  const applyTpl = async (key: string) => {
    try { await api(`/api/ed/docs/${id}/template`, { method: "POST", body: { key } }); emitDocs(); await load(); setTitle((t) => t); }
    catch (e) { flash(e instanceof Error ? e.message : "템플릿을 쓰지 못했습니다"); }
  };
  const duplicate = async () => {
    try { const r = await api<{ id: number }>(`/api/ed/docs/${id}/duplicate`, { method: "POST" }); emitDocs(); router.push(`/v3/docs/${r.id}`); flash("복제했습니다"); }
    catch (e) { flash(e instanceof Error ? e.message : "복제하지 못했습니다"); }
  };
  const makeDb = async () => {
    try { const r = await api<{ id: number }>("/api/ed/docs", { method: "POST", body: { kind: "db", parentId: p.id, title: "" } }); emitDocs(); return r.id; }
    catch (e) { show(`시트를 만들지 못했습니다${e instanceof Error && e.message ? ` · ${e.message}` : ""}`); return null; }
  };
  const restore = async () => {
    try { await api(`/api/ed/docs/${id}/restore`, { method: "POST" }); emitDocs(); await load(); flash("되살렸습니다"); }
    catch (e) { show(`되살리지 못했습니다${e instanceof Error && e.message ? ` · ${e.message}` : ""}`, { label: "다시 시도", run: () => void restore() }); }
  };
  const stateText = state === "saving" ? "저장 중" : state === "dirty" ? "고치는 중" : state === "error" ? "저장 못 함 · 다시 시도 중" : state === "conflict" ? "저장 멈춤" : savedAt ? `저장됨 · ${when(savedAt)}` : `수정 ${when(p.updatedAt)}${p.updatedByName ? ` · ${p.updatedByName}` : ""}`;

  return (
    <div className={`dc-page${p.kind === "db" || wide ? " wide" : ""}`}>
      <div className="dc-top">
        <nav className="dc-crumbs" aria-label="위치">
          <Link href="/v3/docs">문서</Link>
          {d.crumbs.map((c) => <span key={c.id}><i>›</i><Link href={`/v3/docs/${c.id}`}>{pageIcon({ icon: c.icon, kind: "page" })} {c.title || "제목 없음"}</Link></span>)}
        </nav>
        <span className={`dc-state ${state}`} aria-live="polite">{stateText}</span>
        <button type="button" className={`dc-star${fav ? " on" : ""}`} aria-pressed={fav} title={fav ? "즐겨찾기에서 빼기" : "즐겨찾기 (옆 목록 맨 위)"} aria-label="즐겨찾기"
                onClick={() => setFav(toggleFav(id))}>{fav ? "★" : "☆"}</button>
        {p.visibility === "private" && <span className="dc-priv">나만 보기</span>}
        {canWrite && (
          <div className="dc-more">
            <button type="button" className="dc-mbtn" aria-expanded={menu === "more"} onClick={() => setMenu(menu === "more" ? "" : "more")}>···</button>
            {menu === "more" && (
              <div className="dc-menu" onMouseLeave={() => setMenu("")} onKeyDown={(e) => { if (e.key === "Escape") setMenu(""); }}>
                {mine && <button type="button" onClick={() => { setMenu(""); void patch({ visibility: p.visibility === "team" ? "private" : "team" }, p.visibility === "team" ? "나만 보기로 바꿨습니다" : "팀에 공개했습니다").then(load); }}>
                  {p.visibility === "team" ? "나만 보기로" : "팀에 공개"}</button>}
                <label>옮기기
                  <select value={p.parentId ?? ""} onChange={(e) => { setMenu(""); void patch({ parentId: e.target.value ? Number(e.target.value) : null }, "옮겼습니다").then(load); }}>
                    <option value="">맨 위</option>
                    {targets.map((t) => <option key={t.id} value={t.id}>{pageIcon(t)} {pageName(t)}</option>)}
                  </select>
                </label>
                <button type="button" onClick={() => { setMenu(""); void duplicate(); }}>복제 (아래 페이지 · 시트까지)</button>
                <button type="button" onClick={() => { setMenu(""); const w = !wide; setWideS(w); setWide(id, w); }}>{wide ? "보통 너비" : "넓게 보기"}</button>
                <button type="button" onClick={() => { setMenu(""); setTimeout(() => window.print(), 50); }}>인쇄 · PDF로 저장</button>
                <button type="button" className="rm" onClick={() => { setMenu(""); void trash(); }}>휴지통으로</button>
              </div>
            )}
          </div>
        )}
      </div>

      {!p.active && <div className="dc-banner">휴지통에 있는 페이지입니다. {tree.me.write && <button type="button" onClick={() => void restore()}>되살리기</button>}</div>}
      {state === "conflict" && (
        <div className="dc-banner warn" role="alert">
          {conflictBy} 님이 이 페이지를 먼저 고쳤습니다. 내 고친 내용은 아직 저장하지 않았습니다.
          <button type="button" disabled={copying} onClick={() => void saveCopy()}>{copying ? "남기는 중…" : "내 글을 사본으로 저장"}</button>
          <button type="button" className="gh" onClick={() => { if (window.confirm("내가 고친 내용을 버리고 새로 불러올까요? (글자만 클립보드에 복사해 둡니다)")) void reloadMine(); }}>버리고 새로 불러오기</button>
        </div>
      )}
      {newer && state !== "conflict" && (
        <div className="dc-banner" role="status">
          {newer} 님이 이 페이지를 고쳤습니다.
          <button type="button" onClick={() => void load()}>새로 불러오기</button>
        </div>
      )}

      <div className="dc-head">
        <div className="dc-iconw">
          <button type="button" className={`dc-icon${p.icon ? "" : " empty"}`} disabled={!canWrite} onClick={() => setMenu(menu === "icon" ? "" : "icon")} aria-label="아이콘 고르기">
            {p.icon || (canWrite ? "＋ 아이콘" : pageIcon(p))}
          </button>
          {menu === "icon" && (
            <div className="dc-icons" onMouseLeave={() => setMenu("")} onKeyDown={(e) => { if (e.key === "Escape") setMenu(""); }}>
              {ICONS.map((ic) => <button key={ic} type="button" onClick={() => { setMenu(""); setD({ ...d, page: { ...p, icon: ic } }); void patch({ icon: ic }); }}>{ic}</button>)}
              {p.icon && <button type="button" className="rm" onClick={() => { setMenu(""); setD({ ...d, page: { ...p, icon: "" } }); void patch({ icon: "" }); }}>빼기</button>}
            </div>
          )}
        </div>
        <textarea ref={titleRef} className="dc-title" rows={1} value={title} readOnly={!canWrite} maxLength={200} aria-label="페이지 제목"
                  placeholder={p.kind === "db" ? "시트 제목을 쓰세요" : "제목을 쓰세요"} onChange={(e) => onTitle(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); editorRef.current?.commands.focus("start"); } }} />
      </div>

      {canWrite && p.kind === "page" && !typed && isEmptyDoc(p.content) && (
        <div className="dc-tpl" aria-label="템플릿으로 시작">
          <span>빈 페이지로 바로 쓰거나, 모양을 골라 시작하세요</span>
          <div>{TPL_LIST.map((t) => <button key={t.key} type="button" onClick={() => void applyTpl(t.key)}><i>{t.icon}</i>{t.label}</button>)}</div>
        </div>
      )}
      {p.kind === "db" ? (
        <DbView key={loadKey} pageId={p.id} schema={p.schema} rows={d.rows} editable={canWrite} title={pageName({ title, kind: "db" })}
                version={p.version} onReload={() => void load()}
                onSchema={(schema) => setD({ ...d, page: { ...p, schema } })} />
      ) : (
        <DocEditor key={loadKey} content={p.content} editable={canWrite} onChange={onChange}
                   onReady={(e) => { editorRef.current = e; }} onNavigate={(href) => router.push(href)}
                   onSubpage={canWrite ? () => sub("page") : undefined}
                   onUpload={canWrite ? (f) => uploadDocFile(p.id, f) : undefined}
                   onMakeDb={canWrite ? makeDb : undefined} onNotice={flash} />
      )}

      {(children.length > 0 || canWrite) && (
        <div className="dc-children">
          <h2 className="dc-h2">하위 페이지{children.length ? <span> {children.length}</span> : null}</h2>
          {children.map((c) => (
            <Link key={c.id} href={`/v3/docs/${c.id}`} className="dc-child"><i>{pageIcon(c)}</i><b>{pageName(c)}</b><small>{when(c.updatedAt)}</small></Link>
          ))}
          {canWrite && (
            <div className="dc-child-add">
              <button type="button" onClick={() => void subGo("page")}>+ 하위 페이지</button>
              <button type="button" onClick={() => void subGo("db")}>+ 하위 시트</button>
            </div>
          )}
        </div>
      )}
      {toast}
    </div>
  );
}

/** 휴지통 — 지운 페이지(아래 페이지는 함께 돌아온다) */
export function DocsTrash() {
  const [list, setList] = useState<(DocNode & { deletedAt: string; deletedByName: string | null })[] | null>(null);
  const load = useCallback(async () => { try { setList((await api<{ trash: NonNullable<typeof list> }>("/api/ed/docs?trash=1")).trash); } catch { setList([]); } }, []);
  useEffect(() => { void load(); }, [load]);
  const [toast, show] = useToast();
  const restore = async (id: number): Promise<void> => {
    try { await api(`/api/ed/docs/${id}/restore`, { method: "POST" }); emitDocs(); await load(); show("되살렸습니다"); }
    catch (e) { show(`되살리지 못했습니다${e instanceof Error && e.message ? ` · ${e.message}` : ""}`, { label: "다시 시도", run: () => void restore(id) }); }
  };
  return (
    <div className="dc-page">
      <h1 className="ed-h1">휴지통</h1>
      <p className="dc-lead">지운 페이지는 여기 남습니다. 되살리면 함께 지운 아래 페이지도 돌아옵니다.</p>
      {!list ? <div className="dc-none">불러오는 중</div> : list.length === 0 ? <div className="dc-none">휴지통이 비었습니다</div> : list.map((t) => (
        <div key={t.id} className="dc-trash-row">
          <i>{pageIcon(t)}</i><b>{pageName(t)}</b><small>{when(t.deletedAt)}{t.deletedByName ? ` · ${t.deletedByName}` : ""}</small>
          <button type="button" className="ed-btn sm" onClick={() => void restore(t.id)}>되살리기</button>
        </div>
      ))}
      {toast}
    </div>
  );
}
