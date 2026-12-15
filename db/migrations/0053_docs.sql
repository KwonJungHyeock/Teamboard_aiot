-- 문서 (2026-12-15) — 노션처럼 쓰는 페이지 · 데이터베이스 표. 구글 시트 · 노션에 나눠 쓰던 업무 기록을 한곳에.
--
--   doc_page  페이지 하나. kind = 'page'(글) | 'db'(표). 하위 페이지는 parent_id 로 나무 모양
--             content  글 본문(편집기 JSON) · body_text 찾기용 글자만 · schema 표의 열 목록(JSON)
--             visibility 'team'(팀 공개, 기본) | 'private'(나만). 나만 페이지 아래는 나만
--             version  저장할 때마다 1씩 — 둘이 같이 고치면 늦게 저장한 쪽에 「새로 불러오기」를 띄운다
--             지우기는 휴지통(is_active = false, deleted_at) — 되살릴 수 있다. 영구 삭제 없음
--   doc_row   표의 한 줄. cells = { 열id: 값 }. 지우기는 is_active = false
--
-- 기존 표는 건드리지 않는다. 팀 칸(team_id)은 0036 · 0042 규칙. 0051(운영 전략 브랜치) · 0052(고객상담) 다음 번호.
-- 되돌리기: db/migrations/rollback/0053_docs_down.sql

CREATE TABLE IF NOT EXISTS doc_page (
  id          SERIAL PRIMARY KEY,
  parent_id   INTEGER REFERENCES doc_page(id),
  kind        TEXT NOT NULL DEFAULT 'page' CHECK (kind IN ('page', 'db')),
  title       TEXT NOT NULL DEFAULT '',
  icon        TEXT NOT NULL DEFAULT '',
  content     JSONB NOT NULL DEFAULT '{}'::jsonb,
  body_text   TEXT NOT NULL DEFAULT '',
  schema      JSONB NOT NULL DEFAULT '[]'::jsonb,
  visibility  TEXT NOT NULL DEFAULT 'team' CHECK (visibility IN ('team', 'private')),
  sort_order  INTEGER NOT NULL DEFAULT 0,
  version     INTEGER NOT NULL DEFAULT 1,
  created_by  INTEGER NOT NULL REFERENCES actor(id),
  updated_by  INTEGER REFERENCES actor(id),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  is_active   BOOLEAN NOT NULL DEFAULT true,
  deleted_at  TIMESTAMPTZ,
  deleted_by  INTEGER REFERENCES actor(id),
  CONSTRAINT doc_page_not_self CHECK (parent_id IS NULL OR parent_id <> id)
);
CREATE INDEX IF NOT EXISTS idx_doc_page_tree ON doc_page (parent_id, sort_order, id) WHERE is_active;
CREATE INDEX IF NOT EXISTS idx_doc_page_recent ON doc_page (updated_at DESC) WHERE is_active;

CREATE TABLE IF NOT EXISTS doc_row (
  id          SERIAL PRIMARY KEY,
  page_id     INTEGER NOT NULL REFERENCES doc_page(id),
  cells       JSONB NOT NULL DEFAULT '{}'::jsonb,
  sort_order  INTEGER NOT NULL DEFAULT 0,
  created_by  INTEGER REFERENCES actor(id),
  updated_by  INTEGER REFERENCES actor(id),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  is_active   BOOLEAN NOT NULL DEFAULT true
);
CREATE INDEX IF NOT EXISTS idx_doc_row_page ON doc_row (page_id, sort_order, id) WHERE is_active;

DO $$
DECLARE
  t INTEGER;
  tb TEXT;
BEGIN
  SELECT id INTO t FROM team WHERE key = 'aiot';
  IF t IS NULL THEN
    RAISE EXCEPTION '0053: team.key = aiot 행이 없다 (0036 이 덜 돌았다)';
  END IF;
  FOREACH tb IN ARRAY ARRAY['doc_page', 'doc_row'] LOOP
    EXECUTE format('ALTER TABLE %I ADD COLUMN IF NOT EXISTS team_id INTEGER REFERENCES team(id)', tb);
    EXECUTE format('ALTER TABLE %I ALTER COLUMN team_id SET DEFAULT %s', tb, t);
    EXECUTE format('UPDATE %I SET team_id = %s WHERE team_id IS NULL', tb, t);
    EXECUTE format('ALTER TABLE %I ALTER COLUMN team_id SET NOT NULL', tb);
    EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON %I (team_id)', 'idx_' || tb || '_team', tb);
  END LOOP;
END $$;
