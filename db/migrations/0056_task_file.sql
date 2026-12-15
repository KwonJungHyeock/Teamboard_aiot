-- 업무 첨부 파일 (2026-12 점검) — 업무 상세에서 파일을 붙인다. 문서 화면의 올리기와 같은 길(운영 Blob · 로컬 임시 폴더).
--
--   · 파일 자체는 저장소에, 이 표에는 경로(pathname) · 이름 · 크기 · 형식만 둔다.
--   · 경로 규칙: taskfiles/<업무 번호>/<uuid>-<이름>
--   · 빼기는 소프트 삭제(is_active = false). 저장소의 파일은 지우지 않는다(되살릴 수 있게).
--   · 읽기는 그 업무를 볼 수 있는 사람만(API 가 visibleTaskSql 로 본다).

CREATE TABLE IF NOT EXISTS task_file (
  id          SERIAL PRIMARY KEY,
  task_id     INTEGER NOT NULL REFERENCES task(id),
  pathname    TEXT NOT NULL,
  name        TEXT NOT NULL,
  size        INTEGER NOT NULL CHECK (size >= 0),
  mime        TEXT NOT NULL,
  created_by  INTEGER REFERENCES actor(id),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  is_active   BOOLEAN NOT NULL DEFAULT true,
  removed_by  INTEGER REFERENCES actor(id),
  removed_at  TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS task_file_pathname_uq ON task_file (pathname);
CREATE INDEX IF NOT EXISTS task_file_task_idx ON task_file (task_id) WHERE is_active;
