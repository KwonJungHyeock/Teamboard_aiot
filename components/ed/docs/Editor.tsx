"use client";

// 노션처럼 쓰는 편집기 — Tiptap(ProseMirror).
//   「/」 → 블록 고르기(제목 · 목록 · 할 일 · 인용 · 코드 · 구분선 · 표 · 하위 페이지 · 오늘 날짜)
//   마크다운 단축키: # 제목 · - 목록 · 1. 번호 · [] 할 일 · > 인용 · ``` 코드 · --- 구분선
//   글자를 고르면 서식 메뉴(굵게 · 기울임 · 밑줄 · 취소선 · 형광 · 코드 · 링크)
//   표 안에 있으면 위에 표 도구(줄 · 열 더하기 · 지우기)
//   노션 · 구글 문서에서 복사한 내용은 제목 · 목록 · 표 모양 그대로 붙는다
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { Extension, type Editor as TEditor, type Range } from "@tiptap/core";
import { EditorContent, ReactRenderer, useEditor, useEditorState, type JSONContent } from "@tiptap/react";
import { BubbleMenu } from "@tiptap/react/menus";
import StarterKit from "@tiptap/starter-kit";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import { TableKit } from "@tiptap/extension-table";
import { Placeholder } from "@tiptap/extensions";
import Highlight from "@tiptap/extension-highlight";
import Suggestion, { type SuggestionKeyDownProps, type SuggestionProps } from "@tiptap/suggestion";
import { todayKst } from "@/lib/ed/core";

interface SlashItem { key: string; label: string; hint: string; mark: string; words: string; run: (e: TEditor, r: Range) => void }

function slashItems(onSubpage?: (e: TEditor, r: Range) => void): SlashItem[] {
  const at = (e: TEditor, r: Range) => e.chain().focus().deleteRange(r);
  const items: SlashItem[] = [
    { key: "p", label: "본문", hint: "그냥 글", mark: "가", words: "본문 글 text paragraph", run: (e, r) => at(e, r).setParagraph().run() },
    { key: "h1", label: "제목 1", hint: "큰 제목 · # 띄어쓰기", mark: "H1", words: "제목 heading h1 큰", run: (e, r) => at(e, r).setNode("heading", { level: 1 }).run() },
    { key: "h2", label: "제목 2", hint: "중간 제목 · ## 띄어쓰기", mark: "H2", words: "제목 heading h2 중간", run: (e, r) => at(e, r).setNode("heading", { level: 2 }).run() },
    { key: "h3", label: "제목 3", hint: "작은 제목 · ### 띄어쓰기", mark: "H3", words: "제목 heading h3 작은", run: (e, r) => at(e, r).setNode("heading", { level: 3 }).run() },
    { key: "ul", label: "글머리 목록", hint: "- 띄어쓰기", mark: "•", words: "목록 글머리 bullet list ul", run: (e, r) => at(e, r).toggleBulletList().run() },
    { key: "ol", label: "번호 목록", hint: "1. 띄어쓰기", mark: "1.", words: "번호 목록 numbered ordered ol", run: (e, r) => at(e, r).toggleOrderedList().run() },
    { key: "todo", label: "할 일 목록", hint: "[] 띄어쓰기", mark: "☑", words: "할일 체크 체크리스트 todo task check", run: (e, r) => at(e, r).toggleTaskList().run() },
    { key: "quote", label: "인용", hint: "> 띄어쓰기", mark: "❝", words: "인용 quote 강조", run: (e, r) => at(e, r).toggleBlockquote().run() },
    { key: "code", label: "코드", hint: "``` 입력", mark: "</>", words: "코드 code", run: (e, r) => at(e, r).toggleCodeBlock().run() },
    { key: "hr", label: "구분선", hint: "--- 입력", mark: "—", words: "구분선 줄 divider hr line", run: (e, r) => at(e, r).setHorizontalRule().run() },
    { key: "table", label: "표", hint: "3 × 3 표", mark: "▦", words: "표 table 테이블", run: (e, r) => at(e, r).insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run() },
    { key: "date", label: "오늘 날짜", hint: todayKst(), mark: "📅", words: "날짜 오늘 date today", run: (e, r) => at(e, r).insertContent(`${todayKst()} `).run() },
  ];
  if (onSubpage) items.push({ key: "sub", label: "하위 페이지", hint: "이 페이지 아래에 새 페이지", mark: "📄", words: "페이지 하위 page sub", run: (e, r) => onSubpage(e, r) });
  return items;
}

const SlashList = forwardRef<{ onKeyDown: (p: SuggestionKeyDownProps) => boolean }, SuggestionProps<SlashItem>>(function SlashList(props, ref) {
  const [i, setI] = useState(0);
  useEffect(() => setI(0), [props.items]);
  const pick = (n: number) => { const it = props.items[n]; if (it) props.command(it); };
  useImperativeHandle(ref, () => ({
    onKeyDown: ({ event }) => {
      if (event.key === "ArrowDown") { setI((x) => (x + 1) % Math.max(1, props.items.length)); return true; }
      if (event.key === "ArrowUp") { setI((x) => (x - 1 + props.items.length) % Math.max(1, props.items.length)); return true; }
      if (event.key === "Enter") { pick(i); return true; }
      return false;
    },
  }));
  if (!props.items.length) return <div className="dc-slash"><div className="dc-slash-none">맞는 블록이 없습니다</div></div>;
  return (
    <div className="dc-slash" role="listbox" aria-label="블록 고르기">
      {props.items.map((it, n) => (
        <button key={it.key} type="button" role="option" aria-selected={n === i} className={n === i ? "on" : undefined}
                onMouseEnter={() => setI(n)} onMouseDown={(e) => { e.preventDefault(); pick(n); }}>
          <i>{it.mark}</i><span><b>{it.label}</b><small>{it.hint}</small></span>
        </button>
      ))}
    </div>
  );
});

function slashExtension(getSubpage: () => ((e: TEditor, r: Range) => void) | undefined) {
  return Extension.create({
    name: "slashCommand",
    addProseMirrorPlugins() {
      return [Suggestion<SlashItem>({
        editor: this.editor, char: "/", allowSpaces: false,
        // 코드 칸 안에서는 「/」가 그냥 글자다
        allow: ({ editor }) => !editor.isActive("codeBlock"),
        items: ({ query }) => {
          const q = query.trim().toLowerCase();
          return slashItems(getSubpage()).filter((it) => !q || it.label.toLowerCase().includes(q) || it.words.toLowerCase().includes(q));
        },
        command: ({ editor, range, props }) => props.run(editor, range),
        render: () => {
          let comp: ReactRenderer<{ onKeyDown: (p: SuggestionKeyDownProps) => boolean }, SuggestionProps<SlashItem>> | null = null;
          const place = (p: SuggestionProps<SlashItem>) => {
            const r = p.clientRect?.();
            if (!r || !comp) return;
            const el = comp.element as HTMLElement;
            const below = r.bottom + 6, h = Math.min(360, el.offsetHeight || 320);
            el.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - 300))}px`;
            el.style.top = `${below + h > window.innerHeight - 8 ? Math.max(8, r.top - h - 6) : below}px`;
          };
          return {
            onStart: (p) => {
              comp = new ReactRenderer(SlashList, { props: p, editor: p.editor });
              const el = comp.element as HTMLElement;
              el.style.position = "fixed"; el.style.zIndex = "60";
              document.body.appendChild(el);
              requestAnimationFrame(() => place(p));
            },
            onUpdate: (p) => { comp?.updateProps(p); place(p); },
            onKeyDown: (p) => {
              if (p.event.key === "Escape") { (comp?.element as HTMLElement | undefined)?.remove(); return true; }
              return comp?.ref?.onKeyDown(p) ?? false;
            },
            onExit: () => { (comp?.element as HTMLElement | undefined)?.remove(); comp?.destroy(); comp = null; },
          };
        },
      })];
    },
  });
}

export interface EditorHandle { editor: TEditor | null }

export default function DocEditor({ content, editable, onChange, onSubpage, onReady, onNavigate }: {
  content: JSONContent | null; editable: boolean; onChange: (json: JSONContent) => void;
  /** 앱 안 링크(/v3/…)를 눌렀을 때 — 화면을 다시 읽지 않고 옮긴다 */
  onNavigate?: (href: string) => void;
  /** 「/하위 페이지」 — 새 페이지를 만들고 그 주소를 돌려준다 */
  onSubpage?: () => Promise<{ id: number; title: string } | null>;
  onReady?: (e: TEditor) => void;
}) {
  // 편집기 확장은 처음 한 번만 만들어진다 — 바뀌는 함수는 ref 로 넘긴다
  const subRef = useRef(onSubpage);
  subRef.current = onSubpage;
  const navRef = useRef(onNavigate);
  navRef.current = onNavigate;
  // 사람이 손대기 전의 변경(불러온 내용을 편집기가 다듬는 것)은 저장하지 않는다 —
  // 안 그러면 페이지를 열기만 해도 저장돼, 같이 보던 사람이 「먼저 고쳤다」로 막힌다
  const touched = useRef(false);
  const touch = () => { touched.current = true; return false; };
  const editor = useEditor({
    immediatelyRender: false,
    editable,
    extensions: [
      StarterKit.configure({ heading: { levels: [1, 2, 3] }, link: { openOnClick: false, autolink: true, defaultProtocol: "https" } }),
      TaskList, TaskItem.configure({ nested: true }),
      TableKit.configure({ table: { resizable: true } }),
      Highlight,
      Placeholder.configure({
        placeholder: ({ node }) => (node.type.name === "heading" ? "제목" : "「/」를 누르면 블록을 고를 수 있습니다"),
        showOnlyCurrent: true,
      }),
      slashExtension(() => (subRef.current ? async (e: TEditor, r: Range) => {
        e.chain().focus().deleteRange(r).run();
        const made = await subRef.current?.();
        if (made) e.chain().focus().insertContent([{ type: "text", text: `📄 ${made.title || "새 페이지"}`, marks: [{ type: "link", attrs: { href: `/v3/docs/${made.id}` } }] }, { type: "text", text: " " }]).run();
      } : undefined)),
    ],
    content: content && Object.keys(content).length ? content : undefined,
    onUpdate: ({ editor: e }) => { if (touched.current) onChange(e.getJSON()); },
    editorProps: {
      attributes: { class: "dc-prose", spellcheck: "false" },
      handleDOMEvents: { keydown: touch, mousedown: touch, paste: touch, drop: touch, beforeinput: touch, compositionstart: touch },
      // 앱 안 링크(하위 페이지 등)는 눌러서 바로 옮긴다. 바깥 링크는 고치는 중이면 Ctrl/⌘ 와 함께 눌러 새 탭으로
      handleClickOn: (view, _pos, _node, _np, event) => {
        const a = (event.target as HTMLElement).closest("a");
        if (!a) return false;
        const href = a.getAttribute("href") ?? "";
        if (href.startsWith("/")) { if (navRef.current) navRef.current(href); else window.location.assign(href); return true; }
        if (/^https?:/i.test(href) && (!view.editable || event.metaKey || event.ctrlKey)) { window.open(href, "_blank", "noopener"); return true; }
        return false;
      },
    },
  });
  useEffect(() => { if (editor) onReady?.(editor); }, [editor]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { editor?.setEditable(editable); }, [editor, editable]);
  // v3 은 커서가 움직여도 다시 그리지 않는다 — 표 도구 · 서식 메뉴가 쓰는 상태만 따로 구독한다
  const st = useEditorState({
    editor,
    selector: ({ editor: e }) => e ? {
      table: e.isActive("table"), bold: e.isActive("bold"), italic: e.isActive("italic"), underline: e.isActive("underline"),
      strike: e.isActive("strike"), highlight: e.isActive("highlight"), code: e.isActive("code"), link: e.isActive("link"),
      h1: e.isActive("heading", { level: 1 }), h2: e.isActive("heading", { level: 2 }),
    } : null,
  });
  if (!editor || !st) return <div className="dc-prose dc-loading">불러오는 중</div>;

  const inTable = st.table;
  const setLink = () => {
    const prev = editor.getAttributes("link").href as string | undefined;
    const url = window.prompt("링크 주소", prev ?? "https://");
    if (url === null) return;
    if (!url.trim()) editor.chain().focus().extendMarkRange("link").unsetLink().run();
    else editor.chain().focus().extendMarkRange("link").setLink({ href: url.trim() }).run();
  };
  const mk = (label: string, on: boolean, run: () => void, title: string) => (
    <button type="button" className={on ? "on" : undefined} title={title} aria-pressed={on} onMouseDown={(e) => e.preventDefault()} onClick={run}>{label}</button>
  );

  return (
    <div className="dc-ed">
      {editable && inTable && (
        <div className="dc-tbar" role="toolbar" aria-label="표 도구">
          <span>표</span>
          <button type="button" onClick={() => editor.chain().focus().addRowAfter().run()}>+ 줄</button>
          <button type="button" onClick={() => editor.chain().focus().addColumnAfter().run()}>+ 열</button>
          <button type="button" onClick={() => editor.chain().focus().deleteRow().run()}>줄 지우기</button>
          <button type="button" onClick={() => editor.chain().focus().deleteColumn().run()}>열 지우기</button>
          <button type="button" onClick={() => editor.chain().focus().toggleHeaderRow().run()}>머리 줄</button>
          <button type="button" className="rm" onClick={() => editor.chain().focus().deleteTable().run()}>표 지우기</button>
        </div>
      )}
      {editable && (
        <BubbleMenu editor={editor} className="dc-bubble"
                    shouldShow={({ editor: e, from, to }) => from !== to && !e.isActive("codeBlock") && !e.isActive("image")}>
          {mk("B", st.bold, () => editor.chain().focus().toggleBold().run(), "굵게 (Ctrl+B)")}
          {mk("I", st.italic, () => editor.chain().focus().toggleItalic().run(), "기울임 (Ctrl+I)")}
          {mk("U", st.underline, () => editor.chain().focus().toggleUnderline().run(), "밑줄 (Ctrl+U)")}
          {mk("S", st.strike, () => editor.chain().focus().toggleStrike().run(), "취소선")}
          {mk("형광", st.highlight, () => editor.chain().focus().toggleHighlight().run(), "형광펜")}
          {mk("<>", st.code, () => editor.chain().focus().toggleCode().run(), "코드")}
          {mk("링크", st.link, setLink, "링크 (주소 붙이기)")}
          <i className="sep" />
          {mk("H1", st.h1, () => editor.chain().focus().toggleHeading({ level: 1 }).run(), "제목 1")}
          {mk("H2", st.h2, () => editor.chain().focus().toggleHeading({ level: 2 }).run(), "제목 2")}
        </BubbleMenu>
      )}
      <EditorContent editor={editor} />
    </div>
  );
}
