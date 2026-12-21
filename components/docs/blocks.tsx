"use client";

// 편집기에 더하는 블록 — 강조 상자(callout) · 페이지 안 데이터베이스(dbEmbed) · 블록 옮기기(Alt+Shift+↑↓).
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Extension, mergeAttributes, Node } from "@tiptap/core";
import { NodeViewWrapper, ReactNodeViewRenderer, type ReactNodeViewProps } from "@tiptap/react";
import { TextSelection } from "@tiptap/pm/state";
import type { DocCol } from "@/lib/docs/words";
import { api } from "@/components/common/ui";
import DbView, { type DbRow } from "./DbView";
import { emitDocs } from "./shared";

/** 강조 상자 — 앞에 💡. 안에는 문단 · 목록을 자유롭게 */
export const Callout = Node.create({
  name: "callout",
  group: "block",
  content: "block+",
  defining: true,
  parseHTML: () => [{ tag: "div[data-callout]" }],
  renderHTML: ({ HTMLAttributes }) => ["div", mergeAttributes(HTMLAttributes, { "data-callout": "", class: "dc-callout" }), 0],
});

/** 페이지 안 시트 — 아래 시트 페이지를 본문 안에 그대로 보여 주고 고친다 */
export const DbEmbed = Node.create({
  name: "dbEmbed",
  group: "block",
  atom: true,
  selectable: true,
  draggable: false,
  addAttributes: () => ({ pageId: { default: null }, tpl: { default: null } }),
  parseHTML: () => [{ tag: "div[data-db-embed]", getAttrs: (el) => ({ pageId: Number((el as HTMLElement).dataset.pageId) || null }) }],
  renderHTML: ({ node }) => ["div", { "data-db-embed": "", "data-page-id": String(node.attrs.pageId ?? "") }],
  addNodeView() {
    // 표 안의 입력 · 붙여넣기는 편집기가 가로채지 않는다
    return ReactNodeViewRenderer(DbEmbedView, { stopEvent: () => true });
  },
});

function DbEmbedView({ node, editor, selected }: ReactNodeViewProps) {
  const id = Number(node.attrs.pageId);
  const [d, setD] = useState<{ page: { title: string; schema: DocCol[]; active: boolean; version: number }; rows: DbRow[] } | null>(null);
  const [err, setErr] = useState("");
  const [title, setTitle] = useState("");
  const [k, setK] = useState(0);
  const load = useCallback(async () => {
    if (!id) { setErr("시트가 연결되지 않았습니다"); return; }
    try { const x = await api<{ page: { title: string; schema: DocCol[]; active: boolean; version: number }; rows: DbRow[] }>(`/api/ed/docs/${id}`); setD(x); setTitle(x.page.title); setK((n) => n + 1); }
    catch { setErr("시트를 찾을 수 없습니다(지웠거나 볼 수 없는 시트)"); }
  }, [id]);
  useEffect(() => { void load(); }, [load]);
  const editable = editor.isEditable && !!d?.page.active;
  const saveTitle = async () => {
    if (!d || title.trim() === d.page.title) return;
    try { await api(`/api/ed/docs/${id}`, { method: "PATCH", body: { title: title.trim() } }); emitDocs(); setD({ ...d, page: { ...d.page, title: title.trim() } }); } catch { /* 다음에 */ }
  };
  return (
    <NodeViewWrapper className={`dc-embed${selected ? " sel" : ""}`} data-drag-handle="">
      {err ? <div className="dc-embed-err">{err}</div> : !d ? <div className="dc-none">시트 불러오는 중</div> : (
        <>
          <div className="dc-embed-h">
            <span className="mk">▦</span>
            <input value={title} readOnly={!editable} placeholder="제목 없는 시트" aria-label="시트 제목" maxLength={200}
                   onChange={(e) => setTitle(e.target.value)} onBlur={() => void saveTitle()}
                   onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />
            <Link href={`/v3/docs/${id}`} className="open">전체 화면 ↗</Link>
          </div>
          {!d.page.active && <div className="dc-embed-err">휴지통에 있는 시트입니다. 휴지통에서 되살리면 다시 고칠 수 있습니다.</div>}
          <DbView key={k} pageId={id} schema={d.page.schema} rows={d.rows} editable={editable} title={title || "시트"} compact
                  version={d.page.version} onReload={() => void load()}
                  onSchema={(schema) => setD({ ...d, page: { ...d.page, schema } })} />
        </>
      )}
    </NodeViewWrapper>
  );
}

/** 지금 블록(맨 위 단계)을 위 · 아래로 옮긴다 — Alt+Shift+↑ / ↓ */
export const MoveBlock = Extension.create({
  name: "moveBlock",
  addKeyboardShortcuts() {
    const move = (dir: -1 | 1) => () => {
      const { state, view } = this.editor;
      const { $from } = state.selection;
      if ($from.depth < 1) return false;
      const idx = $from.index(0), target = idx + dir;
      if (target < 0 || target >= state.doc.childCount) return false;
      const node = state.doc.child(idx), other = state.doc.child(target);
      const start = $from.before(1), offset = state.selection.from - start;
      let tr = state.tr;
      if (dir < 0) {
        const from = start - other.nodeSize;
        tr = tr.replaceWith(from, start + node.nodeSize, [node, other]);
        tr = tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(from + offset, tr.doc.content.size))));
      } else {
        const end = start + node.nodeSize;
        tr = tr.replaceWith(start, end + other.nodeSize, [other, node]);
        tr = tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(start + other.nodeSize + offset, tr.doc.content.size))));
      }
      view.dispatch(tr.scrollIntoView());
      return true;
    };
    return { "Alt-Shift-ArrowUp": move(-1), "Alt-Shift-ArrowDown": move(1) };
  },
});
