// 문서(0053) 서버 규칙 한 곳.
//   보기: 팀 공개 페이지는 모두, 나만 페이지는 만든 사람만
//   쓰기: 볼 수 있는 사람 중 뷰어 아닌 사람. Claude 를 거친 세션은 쓰지 않는다(화면에서 직접)
//   본문 저장: version 이 맞을 때만 — 그사이 누가 고쳤으면 409(늦게 저장한 쪽이 새로 불러온다)
//   지우기: 휴지통(아래 페이지까지 함께). 되살리면 함께 돌아온다. 영구 삭제 없음
//   시트 열: 본문처럼 version 이 맞을 때만(2026-12 점검 — 둘이 열을 고치면 늦은 쪽이 새로 불러온다)
//   @이름: 본문에 새로 들어간 「@이름」에게 알림(팀 공개 페이지만 — 나만 페이지는 부른 사람이 못 본다)
import { query, queryOne } from "@/lib/db";
import { viaClaude } from "@/lib/claude-guard";
import type { SessionUser } from "@/lib/types";
import { randomUUID } from "node:crypto";
import { coerceCell, defaultSchema, docText, MAX_ROWS_PER_IMPORT, normalizeSchema, type Cells, type DocCol } from "@/lib/docs-words";
import { meetingDocContent, templateOf, type MeetingDocInput } from "@/lib/docs-templates";
import { notifyMentions, resolveMentions } from "@/lib/notify";

export class DocError extends Error { constructor(msg: string, public status = 400, public extra?: Record<string, unknown>) { super(msg); } }

const VISIBLE = (alias: string, me: string) => `(${alias}.visibility = 'team' OR ${alias}.created_by = ${me})`;

export interface DocNode {
  id: number; parentId: number | null; kind: "page" | "db"; title: string; icon: string; visibility: "team" | "private";
  sortOrder: number; updatedAt: string; updatedByName: string | null; createdById: number;
}
interface NodeRow {
  id: number; parent_id: number | null; kind: "page" | "db"; title: string; icon: string; visibility: "team" | "private";
  sort_order: number; updated_at: string; updated_by_name: string | null; created_by: number;
}
const node = (r: NodeRow): DocNode => ({ id: r.id, parentId: r.parent_id, kind: r.kind, title: r.title, icon: r.icon, visibility: r.visibility,
  sortOrder: r.sort_order, updatedAt: r.updated_at, updatedByName: r.updated_by_name, createdById: r.created_by });

/** 볼 수 있는 살아 있는 페이지 전부(나무 그리기용, 본문 없이) */
export async function listTree(me: number): Promise<DocNode[]> {
  return (await query<NodeRow>(
    `SELECT p.id, p.parent_id, p.kind, p.title, p.icon, p.visibility, p.sort_order, p.updated_at::text, u.display_name AS updated_by_name, p.created_by
       FROM doc_page p LEFT JOIN actor u ON u.id = p.updated_by
      WHERE p.is_active AND ${VISIBLE("p", "$1")}
      ORDER BY p.sort_order, p.id`, [me])).map(node);
}
export async function listTrash(me: number): Promise<(DocNode & { deletedAt: string; deletedByName: string | null })[]> {
  const rows = await query<NodeRow & { deleted_at: string; deleted_by_name: string | null }>(
    `SELECT p.id, p.parent_id, p.kind, p.title, p.icon, p.visibility, p.sort_order, p.updated_at::text, u.display_name AS updated_by_name, p.created_by,
            p.deleted_at::text, d.display_name AS deleted_by_name
       FROM doc_page p LEFT JOIN actor u ON u.id = p.updated_by LEFT JOIN actor d ON d.id = p.deleted_by
      WHERE NOT p.is_active AND ${VISIBLE("p", "$1")}
        AND (p.parent_id IS NULL OR (SELECT q.is_active FROM doc_page q WHERE q.id = p.parent_id))
      ORDER BY p.deleted_at DESC NULLS LAST LIMIT 200`, [me]);
  return rows.map((r) => ({ ...node(r), deletedAt: r.deleted_at, deletedByName: r.deleted_by_name }));
}
export async function search(me: number, raw: string): Promise<(DocNode & { snippet: string })[]> {
  const q = raw.trim().slice(0, 100);
  if (!q) return [];
  const rows = await query<NodeRow & { body_text: string }>(
    `SELECT p.id, p.parent_id, p.kind, p.title, p.icon, p.visibility, p.sort_order, p.updated_at::text, u.display_name AS updated_by_name, p.created_by, p.body_text
       FROM doc_page p LEFT JOIN actor u ON u.id = p.updated_by
      WHERE p.is_active AND ${VISIBLE("p", "$1")}
        AND (p.title ILIKE $2 OR p.body_text ILIKE $2
             OR EXISTS (SELECT 1 FROM doc_row r WHERE r.page_id = p.id AND r.is_active AND r.cells::text ILIKE $2))
      ORDER BY (p.title ILIKE $2) DESC, p.updated_at DESC LIMIT 30`, [me, `%${q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`]);
  return rows.map((r) => {
    const i = r.body_text.toLowerCase().indexOf(q.toLowerCase());
    return { ...node(r), snippet: i >= 0 ? r.body_text.slice(Math.max(0, i - 30), i + 70) : "" };
  });
}

interface PageRow {
  id: number; parent_id: number | null; kind: "page" | "db"; title: string; icon: string; content: unknown; schema: unknown;
  visibility: "team" | "private"; version: number; created_by: number; created_by_name: string | null; updated_by_name: string | null;
  created_at: string; updated_at: string; is_active: boolean;
}
async function pageRow(id: number, me: number): Promise<PageRow | null> {
  return queryOne<PageRow>(
    `SELECT p.id, p.parent_id, p.kind, p.title, p.icon, p.content, p.schema, p.visibility, p.version, p.created_by,
            c.display_name AS created_by_name, u.display_name AS updated_by_name, p.created_at::text, p.updated_at::text, p.is_active
       FROM doc_page p LEFT JOIN actor c ON c.id = p.created_by LEFT JOIN actor u ON u.id = p.updated_by
      WHERE p.id = $1 AND ${VISIBLE("p", "$2")}`, [id, me]);
}

export interface DocRow { id: number; cells: Cells; sortOrder: number; updatedAt: string }

export async function getPage(id: number, me: number) {
  const p = await pageRow(id, me);
  if (!p) return null;
  const rows = p.kind === "db"
    ? (await query<{ id: number; cells: Cells; sort_order: number; updated_at: string }>(
        `SELECT id, cells, sort_order, updated_at::text FROM doc_row WHERE page_id = $1 AND is_active ORDER BY sort_order, id LIMIT 5000`, [id]))
        .map((r) => ({ id: r.id, cells: r.cells ?? {}, sortOrder: r.sort_order, updatedAt: r.updated_at }))
    : [];
  // 위 경로(빵부스러기) — 볼 수 있는 조상만
  const crumbs = await query<{ id: number; title: string; icon: string; depth: number }>(
    `WITH RECURSIVE up AS (
       SELECT id, parent_id, title, icon, 0 AS depth FROM doc_page WHERE id = $1
       UNION ALL SELECT d.id, d.parent_id, d.title, d.icon, up.depth + 1 FROM doc_page d JOIN up ON d.id = up.parent_id WHERE up.depth < 20)
     SELECT id, title, icon, depth FROM up WHERE id <> $1 ORDER BY depth DESC`, [id]);
  return {
    page: {
      id: p.id, parentId: p.parent_id, kind: p.kind, title: p.title, icon: p.icon, content: p.content ?? {},
      schema: p.kind === "db" ? normalizeSchema(p.schema) : [], visibility: p.visibility, version: p.version,
      createdById: p.created_by, createdByName: p.created_by_name, updatedByName: p.updated_by_name,
      createdAt: p.created_at, updatedAt: p.updated_at, active: p.is_active,
    },
    rows, crumbs: crumbs.map((c) => ({ id: c.id, title: c.title, icon: c.icon })),
  };
}

function mustWrite(s: SessionUser) {
  if (s.role === "viewer") throw new DocError("보기 전용 계정입니다.", 403);
  if (viaClaude(s)) throw new DocError("문서는 앱 화면에서 직접 고쳐 주세요.", 403);
}
async function writable(s: SessionUser, id: number): Promise<PageRow> {
  mustWrite(s);
  const p = await pageRow(id, s.id);
  if (!p) throw new DocError("페이지를 찾지 못했습니다.", 404);
  if (!p.is_active) throw new DocError("휴지통에 있는 페이지입니다. 되살린 뒤 고쳐 주세요.", 409);
  return p;
}

const text = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);

export async function createPage(s: SessionUser, b: Record<string, unknown>): Promise<number> {
  mustWrite(s);
  const kind = b.kind === "db" ? "db" : "page";
  let parentId: number | null = Number(b.parentId) > 0 ? Number(b.parentId) : null;
  let visibility = b.visibility === "private" ? "private" : "team";
  if (parentId) {
    const par = await writable(s, parentId);
    if (par.visibility === "private") visibility = "private";   // 나만 페이지 아래는 나만
    parentId = par.id;
  }
  // 본문을 함께 받는 것은 글 페이지뿐 — 「저장 충돌 → 내 글을 사본 페이지로」(2026-12 점검)
  const content = kind === "page" && b.content && typeof b.content === "object" ? b.content : null;
  const json = content ? JSON.stringify(content) : "{}";
  if (json.length > 1_500_000) throw new DocError("페이지가 너무 큽니다. 내용을 하위 페이지로 나눠 주세요.");
  const row = await queryOne<{ id: number }>(
    `INSERT INTO doc_page (parent_id, kind, title, icon, schema, visibility, created_by, updated_by, sort_order, content, body_text)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $7,
             COALESCE((SELECT max(sort_order) + 1 FROM doc_page WHERE parent_id IS NOT DISTINCT FROM $1 AND is_active), 1), $8, $9)
     RETURNING id`,
    [parentId, kind, text(b.title, 200), text(b.icon, 8), JSON.stringify(kind === "db" ? defaultSchema() : []), visibility, s.id,
     json, content ? docText(content) : ""]);
  if (kind === "db") {
    for (let i = 1; i <= 3; i++) await query(`INSERT INTO doc_row (page_id, cells, sort_order, created_by, updated_by) VALUES ($1, '{}', $2, $3, $3)`, [row!.id, i, s.id]);
  }
  if (kind === "page" && b.template && !content) await applyTemplate(s, row!.id, b.template);
  if (content && visibility === "team") await mentionNew(s.id, row!.id, text(b.title, 200), "", docText(content));
  return row!.id;
}

/** 페이지 안 표(dbEmbed)의 { tpl } 자리를 실제 표 페이지로 바꾼다 */
function walkJson(n: unknown, fn: (o: Record<string, unknown>) => void) {
  if (!n || typeof n !== "object") return;
  if (Array.isArray(n)) { n.forEach((x) => walkJson(x, fn)); return; }
  const o = n as Record<string, unknown>;
  fn(o);
  if (Array.isArray(o.content)) o.content.forEach((x) => walkJson(x, fn));
}

/**
 * 템플릿 적용 — 비어 있는 글 페이지에만(쓰던 글을 덮지 않는다). 제목 · 아이콘이 비었으면 템플릿 것으로.
 * 템플릿 안의 표는 이 페이지 아래에 표 페이지로 만들고 본문에 끼워 넣는다.
 */
export async function applyTemplate(s: SessionUser, id: number, key: unknown): Promise<void> {
  const tpl = templateOf(key);
  if (!tpl) throw new DocError("없는 템플릿입니다.");
  const p = await writable(s, id);
  if (p.kind !== "page") throw new DocError("글 페이지에만 템플릿을 쓸 수 있습니다.");
  const cur = await queryOne<{ body_text: string; content: unknown }>(`SELECT body_text, content FROM doc_page WHERE id = $1`, [id]);
  if ((cur?.body_text ?? "").trim() || JSON.stringify(cur?.content ?? {}).includes('"dbEmbed"')) throw new DocError("이미 내용이 있는 페이지입니다. 새 페이지에서 템플릿을 고르세요.");
  const content = JSON.parse(JSON.stringify(tpl.content)) as Record<string, unknown>;
  const made: Record<string, number> = {};
  const holes: Record<string, unknown>[] = [];
  walkJson(content, (o) => { if (o.type === "dbEmbed") holes.push(o); });
  for (const o of holes) {
    const k = String((o.attrs as { tpl?: string })?.tpl ?? "");
    const spec = tpl.dbs?.[k];
    if (!spec) continue;
    if (!made[k]) {
      const r = await queryOne<{ id: number }>(
        `INSERT INTO doc_page (parent_id, kind, title, schema, visibility, created_by, updated_by, sort_order)
         VALUES ($1, 'db', $2, $3, $4, $5, $5, COALESCE((SELECT max(sort_order) + 1 FROM doc_page WHERE parent_id = $1 AND is_active), 1)) RETURNING id`,
        [id, spec.title, JSON.stringify(normalizeSchema(spec.schema)), p.visibility, s.id]);
      for (let i = 1; i <= 3; i++) await query(`INSERT INTO doc_row (page_id, cells, sort_order, created_by, updated_by) VALUES ($1, '{}', $2, $3, $3)`, [r!.id, i, s.id]);
      made[k] = r!.id;
    }
    o.attrs = { pageId: made[k] };
  }
  await query(
    `UPDATE doc_page SET content = $2, body_text = $3, version = version + 1, updated_by = $4, updated_at = now(),
            title = CASE WHEN btrim(title) = '' THEN $5 ELSE title END, icon = CASE WHEN icon = '' THEN $6 ELSE icon END
      WHERE id = $1`, [id, JSON.stringify(content), docText(content), s.id, tpl.title, tpl.icon]);
}

/**
 * 복제 — 아래 페이지 · 표 줄까지 통째로. 본문 안의 하위 페이지 링크 · 페이지 안 표 번호는 새 것으로 바꾼다.
 * 맨 위 페이지 제목 뒤에 「(사본)」. 첨부 이미지 · 파일은 원본 페이지의 것을 그대로 가리킨다.
 */
export async function duplicatePage(s: SessionUser, id: number): Promise<number> {
  const root = await writable(s, id);
  const tree = await query<{ id: number; parent_id: number | null; kind: string; title: string; icon: string; content: unknown; body_text: string; schema: unknown; visibility: string; sort_order: number }>(
    `WITH RECURSIVE sub AS (SELECT id FROM doc_page WHERE id = $1
       UNION ALL SELECT d.id FROM doc_page d JOIN sub ON d.parent_id = sub.id WHERE d.is_active AND ${VISIBLE("d", "$2")})
     SELECT p.id, p.parent_id, p.kind, p.title, p.icon, p.content, p.body_text, p.schema, p.visibility, p.sort_order
       FROM doc_page p WHERE p.id IN (SELECT id FROM sub) ORDER BY p.id`, [id, s.id]);
  const map = new Map<number, number>();
  for (const n of tree) {   // 부모가 먼저 오도록 id 순(부모는 자식보다 먼저 만들어졌다)
    const parent = n.id === id ? root.parent_id : map.get(n.parent_id ?? -1) ?? null;
    const r = await queryOne<{ id: number }>(
      `INSERT INTO doc_page (parent_id, kind, title, icon, content, body_text, schema, visibility, created_by, updated_by, sort_order)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $9, $10) RETURNING id`,
      [parent, n.kind, n.id === id ? `${n.title || "제목 없음"} (사본)` : n.title, n.icon, JSON.stringify(n.content ?? {}), n.body_text,
       JSON.stringify(n.schema ?? []), n.visibility, s.id, n.id === id ? n.sort_order + 1 : n.sort_order]);
    map.set(n.id, r!.id);
    if (n.kind === "db") {
      await query(`INSERT INTO doc_row (page_id, cells, sort_order, created_by, updated_by)
                   SELECT $2, cells, sort_order, $3, $3 FROM doc_row WHERE page_id = $1 AND is_active ORDER BY sort_order, id`, [n.id, r!.id, s.id]);
    }
  }
  // 본문 안의 옛 번호 → 새 번호
  for (const [oldId, newId] of Array.from(map.entries())) {
    const row = await queryOne<{ content: unknown }>(`SELECT content FROM doc_page WHERE id = $1`, [newId]);
    const c = row?.content;
    if (!c) continue;
    let changed = false;
    walkJson(c, (o) => {
      if (o.type === "dbEmbed") { const a = o.attrs as { pageId?: number }; const to = a?.pageId ? map.get(Number(a.pageId)) : undefined; if (to) { o.attrs = { ...a, pageId: to }; changed = true; } }
      if (Array.isArray(o.marks)) for (const m of o.marks as { type: string; attrs?: { href?: string } }[]) {
        const hm = m.type === "link" ? m.attrs?.href?.match(/^\/v3\/docs\/(\d+)$/) : null;
        const to = hm ? map.get(Number(hm[1])) : undefined;
        if (to && m.attrs) { m.attrs.href = `/v3/docs/${to}`; changed = true; }
      }
    });
    if (changed) await query(`UPDATE doc_page SET content = $2 WHERE id = $1`, [newId, JSON.stringify(c)]);
    void oldId;
  }
  return map.get(id)!;
}

// ── 첨부(이미지 · 파일) — 저장 경로 docs/{페이지}/{uuid}-{이름} ──
export const DOC_FILE_MAX = 50 * 1024 * 1024;     // 브라우저가 저장소로 바로 올릴 때
export const DOC_BODY_MAX = 4 * 1024 * 1024;      // 함수로 받을 때(운영) — 요청 본문 상한
const FILE_RE = /^docs\/(\d+)\/([0-9a-f-]{36}-[^/]+)$/i;
export const docIdOfPath = (p: string): number | null => { const m = FILE_RE.exec(p); return m ? Number(m[1]) : null; };
export const newDocPath = (id: number, name: string) => `docs/${id}/${randomUUID()}-${name}`;
export const docFileUrl = (pathname: string) => { const m = FILE_RE.exec(pathname); return m ? `/api/ed/docs/${m[1]}/files/${encodeURIComponent(m[2])}` : null; };
/** 올리기 — 고칠 수 있는 페이지여야 한다 */
export async function canUpload(s: SessionUser, id: number): Promise<void> { await writable(s, id); }
/** 읽기 — 그 페이지를 볼 수 있으면(경로에 추측할 수 없는 uuid 가 있다. 올리고 저장되기 전에도 보여야 해서 본문 포함은 묻지 않는다) */
export async function canSeeFile(me: number, id: number): Promise<boolean> { return !!(await pageRow(id, me)); }

/** 페이지 고치기. 본문(content)은 baseVersion 이 지금 version 과 같을 때만 */
export async function updatePage(s: SessionUser, id: number, b: Record<string, unknown>): Promise<{ version: number; updatedAt: string }> {
  const p = await writable(s, id);
  const sets: string[] = [], vals: unknown[] = [id];
  const set = (col: string, v: unknown) => { vals.push(v); sets.push(`${col} = $${vals.length}`); };
  let bump = false;
  let newText: string | null = null;
  if ("title" in b) set("title", text(b.title, 200));
  if ("icon" in b) set("icon", text(b.icon, 8));
  if ("content" in b) {
    if (Number(b.baseVersion) !== p.version) {
      throw new DocError(`${p.updated_by_name ?? "다른 사람"} 님이 이 페이지를 먼저 고쳤습니다. 새로 불러온 뒤 이어서 써 주세요.`, 409, { version: p.version, updatedByName: p.updated_by_name });
    }
    const json = JSON.stringify(b.content ?? {});
    if (json.length > 1_500_000) throw new DocError("페이지가 너무 큽니다. 내용을 하위 페이지로 나눠 주세요.");
    newText = docText(b.content);
    set("content", json); set("body_text", newText); bump = true;
  }
  if ("schema" in b) {
    if (p.kind !== "db") throw new DocError("시트만 열을 바꿀 수 있습니다.");
    // 열(이름 · 종류 · 순서)도 판 번호를 본다 — 안 보면 늦게 고친 사람이 앞사람 열 변경을 말없이 덮는다
    if ("baseVersion" in b && Number(b.baseVersion) !== p.version) {
      throw new DocError(`${p.updated_by_name ?? "다른 사람"} 님이 이 시트의 열을 먼저 바꿨습니다. 새로 불러온 뒤 다시 바꿔 주세요.`, 409, { version: p.version, updatedByName: p.updated_by_name });
    }
    set("schema", JSON.stringify(normalizeSchema(b.schema))); bump = true;
  }
  if ("visibility" in b) {
    if (p.created_by !== s.id) throw new DocError("공개 범위는 만든 사람만 바꿉니다.", 403);
    set("visibility", b.visibility === "private" ? "private" : "team");
  }
  if ("parentId" in b) {
    const to = Number(b.parentId) > 0 ? Number(b.parentId) : null;
    if (to) {
      await writable(s, to);
      const loop = await queryOne<{ n: number }>(
        `WITH RECURSIVE up AS (SELECT id, parent_id FROM doc_page WHERE id = $1
           UNION ALL SELECT d.id, d.parent_id FROM doc_page d JOIN up ON d.id = up.parent_id)
         SELECT count(*)::int AS n FROM up WHERE id = $2`, [to, id]);
      if ((loop?.n ?? 0) > 0) throw new DocError("자기 아래 페이지로는 옮길 수 없습니다.");
    }
    set("parent_id", to);
  }
  if ("sortOrder" in b && Number.isInteger(Number(b.sortOrder))) set("sort_order", Number(b.sortOrder));
  if (!sets.length) return { version: p.version, updatedAt: p.updated_at };
  const before = newText !== null ? (await queryOne<{ body_text: string }>(`SELECT body_text FROM doc_page WHERE id = $1`, [id]))?.body_text ?? "" : "";
  const r = await queryOne<{ version: number; updated_at: string }>(
    `UPDATE doc_page SET ${sets.join(", ")}, ${bump ? "version = version + 1," : ""} updated_by = $${vals.length + 1}, updated_at = now()
      WHERE id = $1 RETURNING version, updated_at::text`, [...vals, s.id]);
  if (newText !== null && p.visibility === "team") {
    await mentionNew(s.id, id, "title" in b ? text(b.title, 200) : p.title, before, newText).catch(() => {});
  }
  return { version: r!.version, updatedAt: r!.updated_at };
}

/** 새로 불린 사람에게만 알림 — 저장할 때마다 같은 「@이름」으로 또 울리지 않게 전 판과 견준다 */
async function mentionNew(author: number, id: number, title: string, before: string, after: string): Promise<void> {
  if (!after.includes("@")) return;
  const had = new Set((await resolveMentions(before, author)).map((m) => m.id));
  const now = await resolveMentions(after, author);
  const fresh = now.filter((m) => !had.has(m.id));
  if (!fresh.length) return;
  const snippet = `문서 「${title.trim() || "제목 없음"}」에서 나를 불렀습니다`;
  // notifyMentions 는 본문 전체를 다시 보므로, 새로 불린 사람 이름만 담은 글로 부른다
  await notifyMentions(fresh.map((m) => `@${m.name}`).join(" "), author, "doc", id, snippet);
}

/** 판 번호만 — 열어 둔 화면이 몇 초마다 「그사이 누가 고쳤나」를 묻는다(본문 없이 가볍게) */
export async function pageMeta(id: number, me: number): Promise<{ version: number; updatedAt: string; updatedByName: string | null; active: boolean } | null> {
  const p = await pageRow(id, me);
  return p ? { version: p.version, updatedAt: p.updated_at, updatedByName: p.updated_by_name, active: p.is_active } : null;
}

/** 휴지통으로 — 아래 페이지까지 */
export async function trashPage(s: SessionUser, id: number): Promise<number> {
  await writable(s, id);
  const r = await query<{ id: number }>(
    `WITH RECURSIVE sub AS (SELECT id FROM doc_page WHERE id = $1
       UNION ALL SELECT d.id FROM doc_page d JOIN sub ON d.parent_id = sub.id WHERE d.is_active)
     UPDATE doc_page SET is_active = false, deleted_at = now(), deleted_by = $2 WHERE id IN (SELECT id FROM sub) RETURNING id`, [id, s.id]);
  return r.length;
}
/** 되살리기 — 같이 지운 아래 페이지까지. 위 페이지가 휴지통에 있으면 맨 위로 */
export async function restorePage(s: SessionUser, id: number): Promise<void> {
  mustWrite(s);
  const p = await pageRow(id, s.id);
  if (!p) throw new DocError("페이지를 찾지 못했습니다.", 404);
  if (p.is_active) return;
  const at = await queryOne<{ deleted_at: string }>(`SELECT deleted_at::text FROM doc_page WHERE id = $1`, [id]);
  await query(
    `WITH RECURSIVE sub AS (SELECT id FROM doc_page WHERE id = $1
       UNION ALL SELECT d.id FROM doc_page d JOIN sub ON d.parent_id = sub.id WHERE NOT d.is_active AND d.deleted_at = $2::timestamptz)
     UPDATE doc_page SET is_active = true, deleted_at = NULL, deleted_by = NULL WHERE id IN (SELECT id FROM sub)`, [id, at?.deleted_at]);
  if (p.parent_id) {
    const par = await queryOne<{ is_active: boolean }>(`SELECT is_active FROM doc_page WHERE id = $1`, [p.parent_id]);
    if (!par?.is_active) await query(`UPDATE doc_page SET parent_id = NULL WHERE id = $1`, [id]);
  }
}

// ── 표의 줄 ─────────────────────────────────────────────────────
async function dbPage(s: SessionUser, id: number): Promise<{ schema: DocCol[] }> {
  const p = await writable(s, id);
  if (p.kind !== "db") throw new DocError("시트가 아닙니다.");
  return { schema: normalizeSchema(p.schema) };
}
const cleanCells = (schema: DocCol[], raw: unknown): Cells => {
  const out: Cells = {};
  const src = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  for (const c of schema) if (c.id in src) out[c.id] = coerceCell(c.type, src[c.id]);
  return out;
};
const touch = (id: number, me: number) => query(`UPDATE doc_page SET updated_at = now(), updated_by = $2 WHERE id = $1`, [id, me]);

/** 줄 더하기 — 하나 또는 여럿(붙여넣기 · CSV) */
export async function addRows(s: SessionUser, id: number, list: unknown[]): Promise<DocRow[]> {
  const { schema } = await dbPage(s, id);
  const rows = list.slice(0, MAX_ROWS_PER_IMPORT);
  const base = await queryOne<{ n: number }>(`SELECT COALESCE(max(sort_order), 0)::int AS n FROM doc_row WHERE page_id = $1`, [id]);
  const out: DocRow[] = [];
  let i = base?.n ?? 0;
  for (const raw of rows) {
    i++;
    const r = await queryOne<{ id: number; cells: Cells; sort_order: number; updated_at: string }>(
      `INSERT INTO doc_row (page_id, cells, sort_order, created_by, updated_by) VALUES ($1, $2, $3, $4, $4) RETURNING id, cells, sort_order, updated_at::text`,
      [id, JSON.stringify(cleanCells(schema, raw)), i, s.id]);
    out.push({ id: r!.id, cells: r!.cells, sortOrder: r!.sort_order, updatedAt: r!.updated_at });
  }
  await touch(id, s.id);
  return out;
}
/** 칸 고치기 — 보낸 칸만 합친다(다른 사람이 같은 줄의 다른 칸을 고쳐도 안 덮는다) */
export async function updateRow(s: SessionUser, id: number, rowId: number, cells: unknown): Promise<Cells> {
  const { schema } = await dbPage(s, id);
  const r = await queryOne<{ cells: Cells }>(
    `UPDATE doc_row SET cells = cells || $3::jsonb, updated_by = $4, updated_at = now()
      WHERE id = $2 AND page_id = $1 AND is_active RETURNING cells`, [id, rowId, JSON.stringify(cleanCells(schema, cells)), s.id]);
  if (!r) throw new DocError("줄을 찾지 못했습니다.", 404);
  await touch(id, s.id);
  return r.cells;
}
export async function removeRow(s: SessionUser, id: number, rowId: number): Promise<void> {
  await dbPage(s, id);
  await query(`UPDATE doc_row SET is_active = false, updated_by = $3, updated_at = now() WHERE id = $2 AND page_id = $1`, [id, rowId, s.id]);
  await touch(id, s.id);
}
/** 지운 줄 되살리기 — 줄 지우기의 「되돌리기」 */
export async function restoreRow(s: SessionUser, id: number, rowId: number): Promise<DocRow> {
  await dbPage(s, id);
  const r = await queryOne<{ id: number; cells: Cells; sort_order: number; updated_at: string }>(
    `UPDATE doc_row SET is_active = true, updated_by = $3, updated_at = now() WHERE id = $2 AND page_id = $1 AND NOT is_active
     RETURNING id, cells, sort_order, updated_at::text`, [id, rowId, s.id]);
  if (!r) throw new DocError("되살릴 줄을 찾지 못했습니다.", 404);
  await touch(id, s.id);
  return { id: r.id, cells: r.cells, sortOrder: r.sort_order, updatedAt: r.updated_at };
}

// ── 앱이 만드는 페이지(2026-12 점검) ───────────────────────────────
/** 묶음 페이지(예: 「회의록」) — 살아 있는 것 하나를 찾고, 없으면 맨 위에 팀 공개로 만든다 */
async function systemPage(key: string, title: string, icon: string, actorId: number): Promise<number> {
  const find = () => queryOne<{ id: number }>(`SELECT id FROM doc_page WHERE system_key = $1 AND is_active`, [key]);
  const have = await find();
  if (have) return have.id;
  await query(
    `INSERT INTO doc_page (kind, title, icon, visibility, created_by, updated_by, system_key, sort_order)
     VALUES ('page', $2, $3, 'team', $4, $4, $1, COALESCE((SELECT max(sort_order) + 1 FROM doc_page WHERE parent_id IS NULL AND is_active), 1))
     ON CONFLICT (system_key) WHERE is_active AND system_key IS NOT NULL DO NOTHING`, [key, title, icon, actorId]);
  return (await find())!.id;
}

/** 회의를 끝내면 「문서 › 회의록」 아래에 결정 · 할 일 · 본문 페이지를 만든다. 새 페이지 번호 */
export async function createMeetingDoc(actorId: number, m: MeetingDocInput): Promise<number> {
  const parent = await systemPage("meetings", "회의록", "📝", actorId);
  const content = meetingDocContent(m);
  const d = m.startedAt.slice(0, 10);
  const kd = (() => { const ms = Date.parse(m.startedAt.replace(" ", "T").replace(/\+00$/, "Z").replace(/([+-]\d\d)$/, "$1:00")); return Number.isFinite(ms) ? new Date(ms + 9 * 3600e3).toISOString().slice(0, 10) : d; })();
  const r = await queryOne<{ id: number }>(
    `INSERT INTO doc_page (parent_id, kind, title, icon, content, body_text, visibility, created_by, updated_by, sort_order)
     VALUES ($1, 'page', $2, '📝', $3, $4, 'team', $5, $5, COALESCE((SELECT min(sort_order) - 1 FROM doc_page WHERE parent_id = $1 AND is_active), 1))
     RETURNING id`, [parent, `${kd} ${m.title}`.slice(0, 200), JSON.stringify(content), docText(content), actorId]);
  return r!.id;
}
