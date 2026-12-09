-- 고객상담 (2026-12-09) — 들어온 상담을 누적한다. 표 둘: 상담 한 건(consult) · 그 뒤 연락 기록(consult_note).
--
--   consult       접수일 · 고객 구분(학원 · 학교 …) · 고객 이름/기관 · 연락처 · 경로 · 상담 내용 · 요청 사항
--                 · 담당 · 상태(접수 · 진행 · 완료 · 보류) · 다음 연락일. 지우기는 is_active = false(소프트)
--   consult_note  상담 뒤 연락한 기록 한 줄씩(누가 · 언제 · 무엇을)
--
-- 낱말(구분 · 경로 · 상태)은 lib/consult-words.ts 한 곳. 상태 CHECK 은 거기와 같아야 한다.
-- 팀 칸(team_id)은 0036 · 0042 규칙대로. 0051 은 운영 전략 브랜치가 쓰고 있어 0052 로 둔다.
-- 연락처는 개인정보다 — 저장소(공개)에는 실제 값을 넣지 않는다. 시드 없음.
-- 되돌리기: db/migrations/rollback/0052_consult_down.sql

CREATE TABLE IF NOT EXISTS consult (
  id           SERIAL PRIMARY KEY,
  received_on  DATE NOT NULL DEFAULT ((now() AT TIME ZONE 'Asia/Seoul')::date),
  kind         TEXT NOT NULL DEFAULT '',
  customer     TEXT NOT NULL DEFAULT '',
  contact      TEXT NOT NULL DEFAULT '',
  channel      TEXT NOT NULL DEFAULT '',
  body         TEXT NOT NULL DEFAULT '',
  request      TEXT NOT NULL DEFAULT '',
  status       TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'doing', 'done', 'hold')),
  owner_id     INTEGER REFERENCES actor(id),
  next_on      DATE,
  created_by   INTEGER REFERENCES actor(id),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  is_active    BOOLEAN NOT NULL DEFAULT true,
  CONSTRAINT consult_has_body CHECK (length(btrim(body)) > 0 OR length(btrim(request)) > 0)
);
CREATE INDEX IF NOT EXISTS idx_consult_recent ON consult (received_on DESC, id DESC) WHERE is_active;
CREATE INDEX IF NOT EXISTS idx_consult_status ON consult (status) WHERE is_active;

CREATE TABLE IF NOT EXISTS consult_note (
  id          SERIAL PRIMARY KEY,
  consult_id  INTEGER NOT NULL REFERENCES consult(id),
  author_id   INTEGER NOT NULL REFERENCES actor(id),
  body        TEXT NOT NULL CHECK (length(btrim(body)) > 0),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_consult_note ON consult_note (consult_id, created_at);

DO $$
DECLARE
  t INTEGER;
  tb TEXT;
BEGIN
  SELECT id INTO t FROM team WHERE key = 'aiot';
  IF t IS NULL THEN
    RAISE EXCEPTION '0052: team.key = aiot 행이 없다 (0036 이 덜 돌았다)';
  END IF;
  FOREACH tb IN ARRAY ARRAY['consult', 'consult_note'] LOOP
    EXECUTE format('ALTER TABLE %I ADD COLUMN IF NOT EXISTS team_id INTEGER REFERENCES team(id)', tb);
    EXECUTE format('ALTER TABLE %I ALTER COLUMN team_id SET DEFAULT %s', tb, t);
    EXECUTE format('UPDATE %I SET team_id = %s WHERE team_id IS NULL', tb, t);
    EXECUTE format('ALTER TABLE %I ALTER COLUMN team_id SET NOT NULL', tb);
    EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON %I (team_id)', 'idx_' || tb || '_team', tb);
  END LOOP;
END $$;
