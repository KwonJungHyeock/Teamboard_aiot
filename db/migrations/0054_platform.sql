-- 플랫폼 현황 (2026-12-15) — 에듀이노 플랫폼(AWS RDS) 고객 · 이용권 · 클래스를 업무관리에서 본다.
--
--   데이터는 **플랫폼 쪽 수집기**가 하루 한 번 묶음(JSON)으로 보낸다. 업무관리는 RDS 에 직접 붙지 않는다.
--   받은 묶음은 「지금 모습」으로 통째로 갈아 끼운다(pf_user · pf_pass · pf_class · pf_kit) —
--   플랫폼이 원본이고 여기는 거울이다. 날짜별 숫자(pf_daily)와 활성지수(pf_score)는
--   쌓아서 추이를 본다. 받은 기록은 pf_import 에 남는다.
--
--   개인정보: 비밀번호 해시 · 접속 IP 는 수집기가 아예 안 보낸다. 이메일은 화면에서 가린다(관리자 제외).
--   저장소(공개)에는 실제 값을 넣지 않는다. 시드 없음.
-- 되돌리기: db/migrations/rollback/0054_platform_down.sql

CREATE TABLE IF NOT EXISTS pf_import (
  id           SERIAL PRIMARY KEY,
  taken_at     TIMESTAMPTZ NOT NULL,
  source       TEXT NOT NULL DEFAULT 'collector' CHECK (source IN ('collector', 'upload')),
  received_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  received_by  INTEGER REFERENCES actor(id),
  counts       JSONB NOT NULL DEFAULT '{}'::jsonb,
  totals       JSONB NOT NULL DEFAULT '{}'::jsonb,
  extra        JSONB NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_pf_import_taken ON pf_import (taken_at DESC);

CREATE TABLE IF NOT EXISTS pf_user  (id INTEGER PRIMARY KEY, data JSONB NOT NULL);
CREATE TABLE IF NOT EXISTS pf_pass  (id INTEGER PRIMARY KEY, user_id INTEGER, data JSONB NOT NULL);
CREATE TABLE IF NOT EXISTS pf_class (id INTEGER PRIMARY KEY, teacher_id INTEGER, data JSONB NOT NULL);
CREATE TABLE IF NOT EXISTS pf_kit   (id INTEGER PRIMARY KEY, data JSONB NOT NULL);
CREATE TABLE IF NOT EXISTS pf_daily (d DATE PRIMARY KEY, data JSONB NOT NULL);
-- 활성지수 기록 — kind: c 클래스 · u 고객(수업의 7할이 클래스 없이 열려서 사람 기준도 센다)
CREATE TABLE IF NOT EXISTS pf_score (
  d       DATE NOT NULL,
  kind    TEXT NOT NULL CHECK (kind IN ('c', 'u')),
  ref_id  INTEGER NOT NULL,
  score   INTEGER NOT NULL,
  PRIMARY KEY (d, kind, ref_id)
);
CREATE INDEX IF NOT EXISTS idx_pf_pass_user ON pf_pass (user_id);
CREATE INDEX IF NOT EXISTS idx_pf_class_teacher ON pf_class (teacher_id);

DO $$
DECLARE
  t INTEGER;
  tb TEXT;
BEGIN
  SELECT id INTO t FROM team WHERE key = 'aiot';
  IF t IS NULL THEN
    RAISE EXCEPTION '0054: team.key = aiot 행이 없다 (0036 이 덜 돌았다)';
  END IF;
  FOREACH tb IN ARRAY ARRAY['pf_import', 'pf_user', 'pf_pass', 'pf_class', 'pf_kit', 'pf_daily', 'pf_score'] LOOP
    EXECUTE format('ALTER TABLE %I ADD COLUMN IF NOT EXISTS team_id INTEGER REFERENCES team(id)', tb);
    EXECUTE format('ALTER TABLE %I ALTER COLUMN team_id SET DEFAULT %s', tb, t);
    EXECUTE format('UPDATE %I SET team_id = %s WHERE team_id IS NULL', tb, t);
    EXECUTE format('ALTER TABLE %I ALTER COLUMN team_id SET NOT NULL', tb);
    EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON %I (team_id)', 'idx_' || tb || '_team', tb);
  END LOOP;
END $$;
