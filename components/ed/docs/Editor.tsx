"use client";

// 노션처럼 쓰는 편집기 — Tiptap(ProseMirror).
//   「/」 → 블록 고르기(제목 · 목록 · 할 일 · 인용 · 코드 · 구분선 · 간단한 표 · 시트 · 하위 페이지 · 오늘 날짜)
//   「@」 → 사람 고르기 — 「@이름 」을 넣는다(팀 페이지면 저장할 때 그 사람에게 알림)
//   마크다운 단축키: # 제목 · - 목록 · 1. 번호 · [] 할 일 · > 인용 · ``` 코드 · --- 구분선
//   글자를 고르면 서식 메뉴(굵게 · 기울임 · 밑줄 · 취소선 · 형광 · 코드 · 링크)
//   표 안에 있으면 위에 표 도구(줄 · 열 더하기 · 지우기)
//   노션 · 구글 문서에서 복사한 내용은 제목 · 목록 · 표 모양 그대로 붙는다
import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import { Extension, type Editor as TEditor, type Range } from "@tiptap/core";
import { EditorContent, ReactRenderer, useEditor, useEditorState, type JSONContent } from "@tiptap/react";
import { BubbleMenu } from "@tiptap/react/menus";
import { NodeSelection, PluginKey } from "@tiptap/pm/state";
import StarterKit from "@tiptap/starter-kit";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import { TableKit } from "@tiptap/extension-table";
import { Placeholder } from "@tiptap/extensions";
import Highlight from "@tiptap/extension-highlight";
import Suggestion, { type SuggestionKeyDownProps, type SuggestionProps } from "@tiptap/suggestion";
import Image from "@tiptap/extension-image";
import { Details, DetailsContent, DetailsSummary } from "@tiptap/extension-details";
import { Color, TextStyle } from "@tiptap/extension-text-style";
import { todayKst } from "@/lib/ed/core";
import { useMeta } from "../data";
import { Callout, DbEmbed, MoveBlock } from "./blocks";
import { sizeText, type Uploaded } from "./upload";

interface SlashItem { key: string; label: string; hint: string; mark: string; words: string; run: (e: TEditor, r: Range) => void }

/** 「/」 메뉴가 부르는 바깥 일 — 파일 고르기 · 시트 만들기 · 하위 페이지 */
interface Ctx { subpage?: (e: TEditor, r: Range) => void; image?: (e: TEditor, r: Range) => void; file?: (e: TEditor, r: Range) => void; db?: (e: TEditor, r: Range) => void }

/** 커서가 맨 바깥 빈 문단에 있으면 그 문단 위치 — 「+」를 띄울 자리 */
function plusPos(e: TEditor): number | null {
  if (!e.isEditable || !e.isFocused) return null;
  const { $from, empty } = e.state.selection;
  if (!empty || $from.depth !== 1 || $from.parent.type.name !== "paragraph" || $from.parent.content.size) return null;
  return $from.before();
}

function slashItems(ctx: Ctx): SlashItem[] {
  const at = (e: TEditor, r: Range) => e.chain().focus().deleteRange(r);
  const items: SlashItem[] = [
    { key: "p", label: "본문", hint: "그냥 글", mark: "가", words: "본문 글 text paragraph", run: (e, r) => at(e, r).setParagraph().run() },
    { key: "h1", label: "제목 1", hint: "큰 주제 · # 띄어쓰기", mark: "H1", words: "제목 주제 heading h1 큰", run: (e, r) => at(e, r).setNode("heading", { level: 1 }).run() },
    { key: "h2", label: "제목 2", hint: "중간 주제 · ## 띄어쓰기", mark: "H2", words: "제목 주제 heading h2 중간", run: (e, r) => at(e, r).setNode("heading", { level: 2 }).run() },
    { key: "h3", label: "제목 3", hint: "작은 주제 · ### 띄어쓰기", mark: "H3", words: "제목 주제 heading h3 작은", run: (e, r) => at(e, r).setNode("heading", { level: 3 }).run() },
  ];
  if (ctx.image) items.push({ key: "img", label: "이미지", hint: "사진 · 캡처 올리기 (붙여넣기 · 끌어놓기도 됨)", mark: "🖼", words: "이미지 사진 그림 image photo picture 캡처", run: ctx.image });
  items.push({ key: "table", label: "간단한 표", hint: "글 사이에 넣는 작은 표 (3 × 3)", mark: "▦", words: "간단한 표 table 테이블", run: (e, r) => at(e, r).insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run() });
  if (ctx.db) items.push({ key: "db", label: "시트", hint: "열 종류 · 정렬 · 찾기 · 엑셀 붙여넣기 되는 표", mark: "▤", words: "시트 표 데이터베이스 database db sheet 엑셀", run: ctx.db });
  items.push(
    { key: "ul", label: "글머리 목록", hint: "- 띄어쓰기", mark: "•", words: "목록 글머리 bullet list ul", run: (e, r) => at(e, r).toggleBulletList().run() },
    { key: "ol", label: "번호 목록", hint: "1. 띄어쓰기", mark: "1.", words: "번호 목록 numbered ordered ol", run: (e, r) => at(e, r).toggleOrderedList().run() },
    { key: "todo", label: "할 일 목록", hint: "[] 띄어쓰기", mark: "☑", words: "할일 체크 체크리스트 todo task check", run: (e, r) => at(e, r).toggleTaskList().run() },
    { key: "toggle", label: "토글", hint: "접었다 펴는 칸", mark: "▸", words: "토글 접기 펼치기 toggle details", run: (e, r) => at(e, r).setDetails().run() },
    { key: "callout", label: "강조 상자", hint: "💡 눈에 띄는 안내", mark: "💡", words: "강조 상자 callout 안내 팁 알림", run: (e, r) => at(e, r).wrapIn("callout").run() },
    { key: "quote", label: "인용", hint: "> 띄어쓰기", mark: "❝", words: "인용 quote", run: (e, r) => at(e, r).toggleBlockquote().run() },
    { key: "code", label: "코드", hint: "``` 입력", mark: "</>", words: "코드 code", run: (e, r) => at(e, r).toggleCodeBlock().run() },
    { key: "hr", label: "구분선", hint: "--- 입력", mark: "—", words: "구분선 줄 divider hr line", run: (e, r) => at(e, r).setHorizontalRule().run() },
  );
  if (ctx.file) items.push({ key: "file", label: "파일 첨부", hint: "PDF · 엑셀 · 한글 · 영상 (50MB까지)", mark: "📎", words: "파일 첨부 file attach pdf 엑셀", run: ctx.file });
  items.push({ key: "date", label: "오늘 날짜", hint: todayKst(), mark: "📅", words: "날짜 오늘 date today", run: (e, r) => at(e, r).insertContent(`${todayKst()} `).run() });
  if (ctx.subpage) items.push({ key: "sub", label: "하위 페이지", hint: "이 페이지 아래에 새 페이지", mark: "📄", words: "페이지 하위 page sub", run: ctx.subpage });
  return items;
}

type PickProps = SuggestionProps<SlashItem> & { empty?: string | null; label?: string };
const SlashList = forwardRef<{ onKeyDown: (p: SuggestionKeyDownProps) => boolean }, PickProps>(function SlashList(props, ref) {
  const [i, setI] = useState(0);
  useEffect(() => setI(0), [props.items]);
  const pick = (n: number) => { const it = props.items[n]; if (it) props.command(it); };
  useImperativeHandle(ref, () => ({
    onKeyDown: ({ event }) => {
      if (event.key === "ArrowDown") { setI((x) => (x + 1) % Math.max(1, props.items.length)); return true; }
      if (event.key === "ArrowUp") { setI((x) => (x - 1 + props.items.length) % Math.max(1, props.items.length)); return true; }
      if (event.key === "Enter") { if (!props.items.length) return false; pick(i); return true; }
      return false;
    },
  }));
  const empty = props.empty === undefined ? "맞는 블록이 없습니다" : props.empty;
  if (!props.items.length) return /\s/.test(props.query) || !empty ? null : <div className="dc-slash"><div className="dc-slash-none">{empty}</div></div>;
  return (
    <div className="dc-slash" role="listbox" aria-label={props.label ?? "블록 고르기"}>
      {props.items.map((it, n) => (
        <button key={it.key} type="button" role="option" aria-selected={n === i} className={n === i ? "on" : undefined}
                onMouseEnter={() => setI(n)} onMouseDown={(e) => { e.preventDefault(); pick(n); }}>
          <i>{it.mark}</i><span><b>{it.label}</b><small>{it.hint}</small></span>
        </button>
      ))}
    </div>
  );
});

function slashExtension(getCtx: () => Ctx) {
  return pickerExtension({ name: "slashCommand", char: "/", allowSpaces: true,   // 「/제목 2」처럼 띄어 써도 찾는다
    list: () => slashItems(getCtx()) });
}

/** 「@」 사람 고르기 — 고르면 「@이름 」 글자를 넣는다(알림은 저장할 때 서버가 새로 부른 사람에게만) */
function mentionExtension(getPeople: () => { id: number; name: string }[]) {
  return pickerExtension({ name: "mentionPick", char: "@", allowSpaces: false, empty: null, label: "부를 사람 고르기",
    list: () => getPeople().map((p) => ({ key: `u${p.id}`, label: p.name, hint: "부르기 · 팀 페이지면 알림", mark: p.name.slice(0, 1), words: p.name,
      run: (e: TEditor, r: Range) => e.chain().focus().deleteRange(r).insertContent(`@${p.name} `).run() })) });
}

function pickerExtension(o: { name: string; char: string; allowSpaces: boolean; list: () => SlashItem[]; empty?: string | null; label?: string }) {
  return Extension.create({
    name: o.name,
    addProseMirrorPlugins() {
      return [Suggestion<SlashItem>({
        editor: this.editor, char: o.char, allowSpaces: o.allowSpaces, pluginKey: new PluginKey(o.name),
        // 코드 칸 안에서는 그냥 글자다
        allow: ({ editor }) => !editor.isActive("codeBlock"),
        items: ({ query }) => {
          const flat = (t: string) => t.toLowerCase().replace(/\s+/g, "");
          const q = flat(query);
          if (query.length > 24) return [];
          return o.list().filter((it) => !q || flat(it.label).includes(q) || flat(it.words).includes(q)).slice(0, 30);
        },
        command: ({ editor, range, props }) => props.run(editor, range),
        render: () => {
          let comp: ReactRenderer<{ onKeyDown: (p: SuggestionKeyDownProps) => boolean }, PickProps> | null = null;
          const extra = { empty: o.empty, label: o.label };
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
              comp = new ReactRenderer(SlashList, { props: { ...p, ...extra }, editor: p.editor });
              const el = comp.element as HTMLElement;
              el.style.position = "fixed"; el.style.zIndex = "60";
              document.body.appendChild(el);
              requestAnimationFrame(() => place(p));
            },
            onUpdate: (p) => { comp?.updateProps({ ...p, ...extra }); place(p); },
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

const COLORS = [
  { v: "", label: "기본" }, { v: "#e5484d", label: "빨강" }, { v: "#d98a06", label: "주황" }, { v: "#1fa971", label: "초록" },
  { v: "#2f5bea", label: "파랑" }, { v: "#7c3aed", label: "보라" }, { v: "#8b93a3", label: "회색" },
];

export default function DocEditor({ content, editable, onChange, onSubpage, onReady, onNavigate, onUpload, onMakeDb, onNotice }: {
  content: JSONContent | null; editable: boolean; onChange: (json: JSONContent) => void;
  /** 앱 안 링크(/v3/…)를 눌렀을 때 — 화면을 다시 읽지 않고 옮긴다 */
  onNavigate?: (href: string) => void;
  /** 「/하위 페이지」 — 새 페이지를 만들고 그 주소를 돌려준다 */
  onSubpage?: () => Promise<{ id: number; title: string } | null>;
  onReady?: (e: TEditor) => void;
  /** 이미지 · 파일 올리기 — 주소를 돌려준다 */
  onUpload?: (f: File) => Promise<Uploaded>;
  /** 페이지 안 시트 — 아래에 시트 페이지를 만들고 번호를 돌려준다 */
  onMakeDb?: () => Promise<number | null>;
  onNotice?: (msg: string) => void;
}) {
  // 편집기 확장은 처음 한 번만 만들어진다 — 바뀌는 함수는 ref 로 넘긴다
  const subRef = useRef(onSubpage);
  subRef.current = onSubpage;
  const navRef = useRef(onNavigate);
  navRef.current = onNavigate;
  // 사람이 손대기 전의 변경(불러온 내용을 편집기가 다듬는 것)은 저장하지 않는다 —
  // 안 그러면 페이지를 열기만 해도 저장돼, 같이 보던 사람이 「먼저 고쳤다」로 막힌다
  const touched = useRef(false);
  // 메뉴는 편집기 바깥 고정 상자에 붙인다 — 편집 영역이 다시 붙으면서 메뉴가 같이 사라지는 것 막기
  const wrapRef = useRef<HTMLDivElement>(null);
  const menuHost = () => wrapRef.current ?? document.body;
  const touch = () => { touched.current = true; return false; };
  const upRef = useRef(onUpload); upRef.current = onUpload;
  const dbRef = useRef(onMakeDb); dbRef.current = onMakeDb;
  const noteRef = useRef(onNotice); noteRef.current = onNotice;
  const meta = useMeta();
  const peopleRef = useRef<{ id: number; name: string }[]>([]); peopleRef.current = meta?.people ?? [];
  /** 파일들을 올려서 pos(없으면 커서)에 넣는다 — 그림은 이미지로, 나머지는 첨부 줄로 */
  const insertFiles = async (e: TEditor, files: File[], pos?: number) => {
    if (!upRef.current || !files.length) return;
    touched.current = true;
    noteRef.current?.(files.length > 1 ? `${files.length}개 올리는 중` : "올리는 중");
    let at = pos;
    for (const f of files) {
      try {
        const u = await upRef.current(f);
        const node = u.type.startsWith("image/") && u.type !== "image/svg+xml"
          ? { type: "image", attrs: { src: u.url, alt: u.name } }
          : { type: "paragraph", content: [{ type: "text", text: `📎 ${u.name} · ${sizeText(u.size)}`, marks: [{ type: "link", attrs: { href: `${u.url}?dl=1` } }] }] };
        // 그림이 골라져 있으면 그 자리를 덮어쓰지 말고 바로 뒤에 넣는다
        if (at === undefined && e.state.selection instanceof NodeSelection) at = e.state.selection.to;
        if (at === undefined) e.chain().focus().insertContent(node).run();
        else { e.chain().focus().insertContentAt(at, node).run(); at = e.state.selection.to; }
      } catch (err) { noteRef.current?.(err instanceof Error ? err.message : "올리지 못했습니다"); return; }
    }
    noteRef.current?.("올렸습니다");
  };
  const pick = (accept: string) => new Promise<File[]>((ok) => {
    const i = document.createElement("input"); i.type = "file"; i.accept = accept; i.multiple = true;
    i.onchange = () => ok(Array.from(i.files ?? [])); i.click();
  });
  /** 「/」 메뉴와 도구줄이 같이 쓰는 넣기 동작 (이미지 · 파일 · 시트 · 하위 페이지) */
  const ctxNow = (): Ctx => ({
    subpage: subRef.current ? async (e: TEditor, r: Range) => {
      e.chain().focus().deleteRange(r).run();
      const made = await subRef.current?.();
      if (made) e.chain().focus().insertContent([{ type: "text", text: `📄 ${made.title || "새 페이지"}`, marks: [{ type: "link", attrs: { href: `/v3/docs/${made.id}` } }] }, { type: "text", text: " " }]).run();
    } : undefined,
    image: upRef.current ? async (e: TEditor, r: Range) => { e.chain().focus().deleteRange(r).run(); await insertFiles(e, await pick("image/*")); } : undefined,
    file: upRef.current ? async (e: TEditor, r: Range) => { e.chain().focus().deleteRange(r).run(); await insertFiles(e, await pick("*/*")); } : undefined,
    db: dbRef.current ? async (e: TEditor, r: Range) => {
      e.chain().focus().deleteRange(r).run();
      const id = await dbRef.current?.();
      if (id) e.chain().focus().insertContent([{ type: "dbEmbed", attrs: { pageId: id } }, { type: "paragraph" }]).run();
    } : undefined,
  });
  const editor = useEditor({
    immediatelyRender: false,
    editable,
    extensions: [
      StarterKit.configure({ heading: { levels: [1, 2, 3] }, link: { openOnClick: false, autolink: true, defaultProtocol: "https" } }),
      TaskList, TaskItem.configure({ nested: true }),
      Image.configure({ resize: { enabled: true, directions: ["left", "right", "bottom-right", "bottom-left"], minWidth: 80, alwaysPreserveAspectRatio: true } }),
      Details.configure({ persist: true }), DetailsSummary, DetailsContent,
      TextStyle, Color,
      Callout, DbEmbed, MoveBlock,
      TableKit.configure({ table: { resizable: true } }),
      Highlight,
      Placeholder.configure({
        placeholder: ({ node }) => (node.type.name === "heading" ? "주제" : node.type.name === "detailsSummary" ? "토글 제목" : "여기에 쓰세요 · 표 · 시트 · 이미지는 위 도구줄에서 (「/」도 됨) · @이름으로 부르기"),
        showOnlyCurrent: true,
      }),
      slashExtension(() => ctxNow()),
      mentionExtension(() => peopleRef.current),
    ],
    content: content && Object.keys(content).length ? content : undefined,
    onUpdate: ({ editor: e }) => { if (touched.current) onChange(e.getJSON()); },
    editorProps: {
      attributes: { class: "dc-prose", spellcheck: "false" },
      handleDOMEvents: { keydown: touch, mousedown: touch, paste: touch, drop: touch, beforeinput: touch, compositionstart: touch },
      // 그림 · 파일 붙여넣기 · 끌어놓기 → 올려서 넣는다
      handlePaste: (view, event) => {
        const files = Array.from(event.clipboardData?.files ?? []);
        if (!files.length || !upRef.current || !view.editable) return false;
        event.preventDefault();
        const ed = edRef.current; if (ed) void insertFiles(ed, files);
        return true;
      },
      handleDrop: (view, event, _slice, moved) => {
        const files = Array.from((event as DragEvent).dataTransfer?.files ?? []);
        if (moved || !files.length || !upRef.current || !view.editable) return false;
        event.preventDefault();
        const pos = view.posAtCoords({ left: (event as DragEvent).clientX, top: (event as DragEvent).clientY })?.pos;
        const ed = edRef.current; if (ed) void insertFiles(ed, files, pos);
        return true;
      },
      // 앱 안 링크(하위 페이지 등)는 눌러서 바로 옮긴다. 바깥 링크는 고치는 중이면 Ctrl/⌘ 와 함께 눌러 새 탭으로
      handleClickOn: (view, _pos, _node, _np, event) => {
        const a = (event.target as HTMLElement).closest("a");
        if (!a) return false;
        const href = a.getAttribute("href") ?? "";
        if (href.startsWith("/api/")) { window.open(href, "_blank", "noopener"); return true; }   // 첨부 내려받기
        if (href.startsWith("/")) { if (navRef.current) navRef.current(href); else window.location.assign(href); return true; }
        if (/^https?:/i.test(href) && (!view.editable || event.metaKey || event.ctrlKey)) { window.open(href, "_blank", "noopener"); return true; }
        return false;
      },
    },
  });
  const edRef = useRef<TEditor | null>(null);
  edRef.current = editor;
  useEffect(() => { if (editor) onReady?.(editor); }, [editor]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { editor?.setEditable(editable); }, [editor, editable]);
  // v3 은 커서가 움직여도 다시 그리지 않는다 — 표 도구 · 서식 메뉴가 쓰는 상태만 따로 구독한다
  const st = useEditorState({
    editor,
    selector: ({ editor: e }) => e ? {
      table: e.isActive("table"), bold: e.isActive("bold"), italic: e.isActive("italic"), underline: e.isActive("underline"),
      strike: e.isActive("strike"), highlight: e.isActive("highlight"), code: e.isActive("code"), link: e.isActive("link"),
      h1: e.isActive("heading", { level: 1 }), h2: e.isActive("heading", { level: 2 }),
      color: (e.getAttributes("textStyle").color as string | undefined) ?? "",
      plusAt: plusPos(e),
      undo: e.can().undo(), redo: e.can().redo(),
      bullet: e.isActive("bulletList"), task: e.isActive("taskList"), callout: e.isActive("callout"),
    } : null,
  });
  // 빈 줄 왼쪽 「+」 — 위치는 그려진 뒤 그 줄 높이에서 잰다
  const [plusTop, setPlusTop] = useState<number | null>(null);
  const plusAt = st?.plusAt ?? null;
  useLayoutEffect(() => {
    if (!editor || plusAt === null || !wrapRef.current) { setPlusTop(null); return; }
    const measure = () => {
      const dom = editor.view.nodeDOM(plusAt) as HTMLElement | null;
      if (!dom?.getBoundingClientRect || !wrapRef.current) { setPlusTop(null); return; }
      const r = dom.getBoundingClientRect(), w = wrapRef.current.getBoundingClientRect();
      setPlusTop(r.top - w.top + r.height / 2 - 13);
    };
    measure();
    // 그림 · 표가 늦게 그려져 높이가 바뀌면 다시 잰다
    const ro = new ResizeObserver(measure);
    ro.observe(editor.view.dom);
    return () => ro.disconnect();
  }, [editor, plusAt]);
  if (!editor || !st) return <div className="dc-prose dc-loading">불러오는 중</div>;

  const inTable = st.table;
  const setLink = () => {
    const prev = editor.getAttributes("link").href as string | undefined;
    const url = window.prompt("링크 주소", prev ?? "https://");
    if (url === null) return;
    if (!url.trim()) editor.chain().focus().extendMarkRange("link").unsetLink().run();
    else editor.chain().focus().extendMarkRange("link").setLink({ href: url.trim() }).run();
  };
  // ── 위 도구줄: 누르면 지금 커서 자리에 넣는다. 아직 편집기를 안 눌렀으면 맨 끝에 ──
  const here = () => {
    touched.current = true;
    if (!editor.isFocused) editor.commands.focus(editor.state.selection.from > 1 ? undefined : "end");
    const at = editor.state.selection.to;
    return { from: at, to: at };
  };
  const tool = (key: string) => {
    const r = here();
    const c = editor.chain().focus();
    if (key === "h2") { (st.h2 ? c.setParagraph() : c.setNode("heading", { level: 2 })).run(); return; }
    if (key === "callout" && st.callout) { c.lift("callout").run(); return; }
    const it = slashItems(ctxNow()).find((x) => x.key === key);
    if (it) void it.run(editor, r);
  };
  /** 「더보기」 — 빈 줄에서 「/」 메뉴를 연다 (글이 있는 줄이면 아래에 새 줄을 만들고) */
  const more = () => {
    here();
    const { $from } = editor.state.selection;
    const c = editor.chain().focus();
    if ($from.parent.content.size) c.setTextSelection($from.end()).splitBlock();
    c.insertContent("/").run();
  };
  const tb = (key: string, label: string, mark: string, on: boolean, title: string) => (
    <button type="button" className={on ? "on" : undefined} aria-pressed={on || undefined} title={title}
            onMouseDown={(e) => e.preventDefault()} onClick={() => tool(key)}><i>{mark}</i>{label}</button>
  );
  const ctx = ctxNow();
  const mk = (label: string, on: boolean, run: () => void, title: string) => (
    <button type="button" className={on ? "on" : undefined} title={title} aria-pressed={on} onMouseDown={(e) => e.preventDefault()} onClick={run}>{label}</button>
  );

  return (
    <div className="dc-ed" ref={wrapRef}>
      {editable && (
        <div className="dc-toolwrap">
          <div className="dc-tools" role="toolbar" aria-label="넣기 도구">
            <button type="button" className="un" title="되돌리기 (Ctrl+Z)" aria-label="되돌리기" disabled={!st.undo}
                    onMouseDown={(e) => e.preventDefault()} onClick={() => editor.chain().focus().undo().run()}><i>↶</i><span>되돌리기</span></button>
            <button type="button" className="un" title="다시 하기 (Ctrl+Shift+Z)" aria-label="다시 하기" disabled={!st.redo}
                    onMouseDown={(e) => e.preventDefault()} onClick={() => editor.chain().focus().redo().run()}><i>↷</i></button>
            <b className="sep" />
            {tb("h2", "주제", "H", st.h2, "이 줄을 큰 글씨 주제로 (한 번 더 누르면 보통 글)")}
            {tb("ul", "목록", "•", st.bullet, "글머리 목록")}
            {tb("todo", "할 일", "☑", st.task, "체크하는 할 일 목록")}
            <b className="sep" />
            {tb("table", "간단한 표", "▦", false, "글 사이에 넣는 작은 표 (3 × 3) — 표 안을 누르면 줄 · 열 더하기 단추가 뜹니다")}
            {ctx.image && tb("img", "이미지", "🖼", false, "사진 · 캡처 올리기 (붙여넣기 · 끌어놓기도 됩니다)")}
            {ctx.file && tb("file", "파일", "📎", false, "PDF · 엑셀 · 한글 · 영상 첨부 (50MB까지)")}
            {ctx.db && tb("db", "시트", "▤", false, "열 종류 · 정렬 · 찾기 · 엑셀 붙여넣기 되는 표")}
            {tb("callout", "강조", "💡", st.callout, "눈에 띄는 안내 상자 (한 번 더 누르면 풀기)")}
            <button type="button" className="more" title="토글 · 인용 · 구분선 · 날짜 · 하위 페이지 …" onMouseDown={(e) => e.preventDefault()} onClick={more}><i>＋</i>더보기</button>
          </div>
          {inTable && (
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
        </div>
      )}
      {editable && (
        <BubbleMenu editor={editor} className="dc-bubble" appendTo={menuHost}
                    shouldShow={({ editor: e, from, to }) => from !== to && !e.isActive("codeBlock") && !e.isActive("image")}>
          {mk("B", st.bold, () => editor.chain().focus().toggleBold().run(), "굵게 (Ctrl+B)")}
          {mk("I", st.italic, () => editor.chain().focus().toggleItalic().run(), "기울임 (Ctrl+I)")}
          {mk("U", st.underline, () => editor.chain().focus().toggleUnderline().run(), "밑줄 (Ctrl+U)")}
          {mk("S", st.strike, () => editor.chain().focus().toggleStrike().run(), "취소선")}
          {mk("형광", st.highlight, () => editor.chain().focus().toggleHighlight().run(), "형광펜")}
          {mk("<>", st.code, () => editor.chain().focus().toggleCode().run(), "코드")}
          {mk("링크", st.link, setLink, "링크 (주소 붙이기)")}
          <i className="sep" />
          {COLORS.map((c) => (
            <button key={c.v || "none"} type="button" className={`sw${st.color === c.v ? " on" : ""}`} title={`글자 색 · ${c.label}`} aria-label={`글자 색 ${c.label}`}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => (c.v ? editor.chain().focus().setColor(c.v).run() : editor.chain().focus().unsetColor().run())}>
              <span style={{ background: c.v || "var(--bg)" }} />
            </button>
          ))}
          <i className="sep" />
          {mk("H1", st.h1, () => editor.chain().focus().toggleHeading({ level: 1 }).run(), "제목 1")}
          {mk("H2", st.h2, () => editor.chain().focus().toggleHeading({ level: 2 }).run(), "제목 2")}
        </BubbleMenu>
      )}
      {editable && plusTop !== null && (
        <div className="dc-plus" style={{ top: plusTop }}>
          <button type="button" title="블록 넣기 (제목 · 간단한 표 · 시트 · 이미지 …)" aria-label="블록 넣기"
                  onMouseDown={(e) => e.preventDefault()} onClick={() => { touched.current = true; editor.chain().focus().insertContent("/").run(); }}>+</button>
        </div>
      )}
      <EditorContent editor={editor} />
      {/* 글 아래 빈 곳을 누르면 맨 끝에서 이어 쓴다 */}
      {editable && <div className="dc-tail" aria-hidden="true" onMouseDown={(e) => { e.preventDefault(); touched.current = true; editor.commands.focus("end"); }} />}
    </div>
  );
}
