// 업무 첨부 파일 (0056, 2026-12 점검) — 문서 화면의 올리기와 같은 길.
//   운영(Blob): 브라우저가 저장소로 바로(최대 50MB) → POST …/files { pathname, name, size, mime } 로 등록.
//   로컬 개발: 파일 본문을 …/files?name= 로 보내면 임시 폴더에.
// 경로 규칙: taskfiles/<업무 번호>/<uuid>-<이름>. 읽기는 그 업무를 볼 수 있는 사람만, 빼기는 올린 사람 · 업무를 고칠 수 있는 사람.
import { randomUUID } from "node:crypto";
import { query, queryOne } from "../core/db";
import { safeName } from "../files/blob";
import { visibleTaskSql } from "../core/visibility";
import { canEditTask } from "./task-permission";
import { viaClaude } from "../ai/claude-guard";
import type { SessionUser } from "../core/types";

export const TASK_FILE_MAX = 50 * 1024 * 1024;
export const TASK_BODY_MAX = 4 * 1024 * 1024;
export const TASK_FILES_PER_TASK = 30;
const PATH_RE = /^taskfiles\/(\d+)\/[0-9a-f-]{36}-[^/]+$/i;
export const taskIdOfPath = (p: string): number | null => { const m = PATH_RE.exec(p); return m ? Number(m[1]) : null; };
export const newTaskFilePath = (taskId: number, name: string) => `taskfiles/${taskId}/${randomUUID()}-${safeName(name)}`;

export class TaskFileError extends Error { constructor(msg: string, public status = 400) { super(msg); } }

export interface TaskFile { id: number; name: string; size: number; mime: string; url: string; byId: number | null; byName: string | null; createdAt: string; canRemove: boolean }

/** 볼 수 있는 업무인가 — 안 보이면 없는 것(404) */
export async function visibleTask(taskId: number, viewer: number) {
  return queryOne<{ id: number; title: string; assignee_id: number | null; created_by: number | null; parent_task_id: number | null }>(
    `SELECT id, title, assignee_id, created_by, parent_task_id FROM task t WHERE id = $1 AND is_active = true AND ${visibleTaskSql("$2")}`,
    [taskId, viewer]);
}

/** 올리기 — 볼 수 있는 사람이면 누구나(댓글과 같다). Claude 를 거친 세션은 못 올린다 */
export async function canAttach(s: SessionUser, taskId: number) {
  if (viaClaude(s)) throw new TaskFileError("파일은 화면에서 직접 올려 주세요.", 403);
  const t = await visibleTask(taskId, s.id);
  if (!t) throw new TaskFileError("업무를 찾을 수 없습니다.", 404);
  const n = await queryOne<{ n: number }>(`SELECT count(*)::int AS n FROM task_file WHERE task_id = $1 AND is_active`, [taskId]);
  if ((n?.n ?? 0) >= TASK_FILES_PER_TASK) throw new TaskFileError(`한 업무에 파일은 ${TASK_FILES_PER_TASK}개까지입니다.`);
  return t;
}

export const fileUrl = (taskId: number, id: number) => `/api/tasks/${taskId}/files/${id}`;

export async function listFiles(s: SessionUser, taskId: number): Promise<TaskFile[]> {
  const t = await visibleTask(taskId, s.id);
  if (!t) throw new TaskFileError("업무를 찾을 수 없습니다.", 404);
  const editor = await canEditTask(s, t);
  const rows = await query<{ id: number; name: string; size: number; mime: string; created_by: number | null; by_name: string | null; created_at: string }>(
    `SELECT f.id, f.name, f.size, f.mime, f.created_by, a.display_name AS by_name, f.created_at::text
       FROM task_file f LEFT JOIN actor a ON a.id = f.created_by
      WHERE f.task_id = $1 AND f.is_active ORDER BY f.created_at, f.id`, [taskId]);
  return rows.map((r) => ({ id: r.id, name: r.name, size: r.size, mime: r.mime, url: fileUrl(taskId, r.id), byId: r.created_by, byName: r.by_name,
    createdAt: r.created_at, canRemove: !viaClaude(s) && (editor || r.created_by === s.id) }));
}

export async function addFile(s: SessionUser, taskId: number, f: { pathname: string; name: string; size: number; mime: string }): Promise<number> {
  const row = await queryOne<{ id: number }>(
    `INSERT INTO task_file (task_id, pathname, name, size, mime, created_by) VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (pathname) DO NOTHING RETURNING id`,
    [taskId, f.pathname, f.name.slice(0, 120), f.size, f.mime, s.id]);
  if (!row) throw new TaskFileError("이미 올린 파일입니다.", 409);
  return row.id;
}

/** 빼기 — 소프트 삭제. 올린 사람 · 업무를 고칠 수 있는 사람만 */
export async function removeFile(s: SessionUser, taskId: number, fileId: number, restore = false): Promise<void> {
  if (viaClaude(s)) throw new TaskFileError("파일은 화면에서 직접 빼 주세요.", 403);
  const t = await visibleTask(taskId, s.id);
  if (!t) throw new TaskFileError("업무를 찾을 수 없습니다.", 404);
  const f = await queryOne<{ id: number; created_by: number | null }>(`SELECT id, created_by FROM task_file WHERE id = $1 AND task_id = $2`, [fileId, taskId]);
  if (!f) throw new TaskFileError("파일을 찾을 수 없습니다.", 404);
  if (f.created_by !== s.id && !(await canEditTask(s, t))) throw new TaskFileError("올린 사람이나 업무 담당 · 만든 사람 · 팀장만 뺄 수 있습니다.", 403);
  await query(
    restore ? `UPDATE task_file SET is_active = true, removed_by = NULL, removed_at = NULL WHERE id = $1`
      : `UPDATE task_file SET is_active = false, removed_by = $2, removed_at = now() WHERE id = $1`,
    restore ? [fileId] : [fileId, s.id]);
}

/** 읽기 — 볼 수 있는 업무의 살아 있는 파일만 */
export async function fileForRead(viewer: number, taskId: number, fileId: number) {
  if (!(await visibleTask(taskId, viewer))) return null;
  return queryOne<{ pathname: string; name: string; mime: string }>(
    `SELECT pathname, name, mime FROM task_file WHERE id = $1 AND task_id = $2 AND is_active`, [fileId, taskId]);
}
