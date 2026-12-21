// 문서(0053) 공통 — 표의 열 종류 · 기본 열 · 붙여넣기(구글 시트) · CSV 풀기 · 본문 글자 뽑기.
// 화면과 서버가 같이 쓴다(순수 함수만).

export const COL_TYPES = [
  { key: "title", label: "이름" },
  { key: "text", label: "글" },
  { key: "number", label: "숫자" },
  { key: "date", label: "날짜" },
  { key: "select", label: "선택" },
  { key: "person", label: "사람" },
  { key: "check", label: "체크" },
  { key: "url", label: "링크" },
] as const;
export type ColType = (typeof COL_TYPES)[number]["key"];
export const colTypeLabel = (t: string) => COL_TYPES.find((c) => c.key === t)?.label ?? t;

export interface DocCol { id: string; name: string; type: ColType; options?: string[]; width?: number }
export type Cells = Record<string, string | number | boolean | null>;

export const MAX_COLS = 40;
export const MAX_ROWS_PER_IMPORT = 2000;

/** 새 표의 기본 열 — 이름 · 상태 · 날짜 · 담당 · 메모 */
export function defaultSchema(): DocCol[] {
  return [
    { id: "c_title", name: "이름", type: "title", width: 260 },
    { id: "c_status", name: "상태", type: "select", options: ["할 일", "진행", "완료"], width: 110 },
    { id: "c_date", name: "날짜", type: "date", width: 130 },
    { id: "c_owner", name: "담당", type: "person", width: 110 },
    { id: "c_note", name: "메모", type: "text", width: 280 },
  ];
}

export const newColId = () => `c_${Math.random().toString(36).slice(2, 9)}`;

/** 열 목록 정리 — 서버 저장 전 · 화면 둘 다. 이름(title) 열은 꼭 하나 맨 앞 */
export function normalizeSchema(raw: unknown): DocCol[] {
  const arr = Array.isArray(raw) ? raw : [];
  const seen = new Set<string>();
  const cols: DocCol[] = [];
  for (const c of arr as Partial<DocCol>[]) {
    if (!c || typeof c.id !== "string" || !c.id || seen.has(c.id)) continue;
    const type = (COL_TYPES.some((t) => t.key === c.type) ? c.type : "text") as ColType;
    seen.add(c.id);
    cols.push({
      id: c.id.slice(0, 40), name: String(c.name ?? "").trim().slice(0, 60) || "열", type,
      ...(type === "select" ? { options: Array.from(new Set((c.options ?? []).map((o) => String(o).trim().slice(0, 40)).filter(Boolean))).slice(0, 50) } : {}),
      ...(Number.isFinite(Number(c.width)) ? { width: Math.max(60, Math.min(600, Math.round(Number(c.width)))) } : {}),
    });
  }
  const ti = cols.findIndex((c) => c.type === "title");
  if (ti < 0) cols.unshift({ id: "c_title", name: "이름", type: "title", width: 260 });
  else if (ti > 0) cols.unshift(cols.splice(ti, 1)[0]);
  // 이름 열이 둘 이상이면 뒤의 것은 글 열로
  return cols.slice(0, MAX_COLS).map((c, i) => (i > 0 && c.type === "title" ? { ...c, type: "text" as ColType } : c));
}

/** 칸 값 하나를 열 종류에 맞게 */
export function coerceCell(type: ColType, v: unknown): string | number | boolean | null {
  if (v === null || v === undefined) return null;
  if (type === "check") return v === true || v === "true" || v === "TRUE" || v === "1" || v === 1 || v === "o" || v === "O" || v === "✓" || v === "v";
  const s = String(v).trim();
  if (!s) return null;
  if (type === "number") { const n = Number(s.replace(/[,\s원%]/g, "")); return Number.isFinite(n) ? n : null; }
  if (type === "date") {
    const m = s.match(/^(\d{4})[-./ ]\s*(\d{1,2})[-./ ]\s*(\d{1,2})/);
    return m ? `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}` : null;
  }
  return s.slice(0, 5000);
}

/** 붙여넣은 표(탭 · 줄바꿈) — 구글 시트 · 엑셀에서 복사한 것. 따옴표 안의 줄바꿈도 지킨다 */
export function parseDelimited(text: string, sep: "\t" | ","): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = "", q = false;
  const s = text.replace(/\r\n?/g, "\n");
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (q) {
      if (ch === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += ch;
    } else if (ch === '"' && cell === "") q = true;
    else if (ch === sep) { row.push(cell); cell = ""; }
    else if (ch === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += ch;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

/** 편집기 JSON → 찾기용 글자 */
export function docText(node: unknown, limit = 20000): string {
  const out: string[] = [];
  const walk = (n: unknown) => {
    if (!n || typeof n !== "object" || out.join(" ").length > limit) return;
    const o = n as { text?: string; content?: unknown[] };
    if (typeof o.text === "string") out.push(o.text);
    if (Array.isArray(o.content)) o.content.forEach(walk);
  };
  walk(node);
  return out.join(" ").replace(/\s+/g, " ").trim().slice(0, limit);
}
