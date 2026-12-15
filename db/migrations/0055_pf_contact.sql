-- 오늘의 팀 목표 (2026-12-15) — 실무자가 플랫폼 회원에게 연락한 기록.
--   요약 화면의 「오늘 연락할 회원」(만료 임박 · 무료권 시작 안 함 · 유료인데 미접속 · 새 가입)에서 결과를 남긴다.
--   하루 연락 미션 · 연속 기록 · 기여자 표시가 이 표로 계산된다. 연락처를 연 것도 남긴다(result = 'opened').
--   pid 는 플랫폼(AWS) 회원 번호 — 업무관리 actor 와 다르다. 지우기 없음(기록).
-- 되돌리기: db/migrations/rollback/0055_pf_contact_down.sql
CREATE TABLE IF NOT EXISTS pf_contact (
  id          SERIAL PRIMARY KEY,
  pid         INTEGER NOT NULL,
  kind        TEXT NOT NULL CHECK (kind IN ('expiring', 'unstarted', 'idle_paid', 'new', 'other')),
  result      TEXT NOT NULL CHECK (result IN ('done', 'noanswer', 'interested', 'bought', 'declined', 'opened')),
  note        TEXT NOT NULL DEFAULT '',
  actor_id    INTEGER NOT NULL REFERENCES actor(id),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_pf_contact_day ON pf_contact (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_pf_contact_pid ON pf_contact (pid, created_at DESC);

DO $$
DECLARE t INTEGER;
BEGIN
  SELECT id INTO t FROM team WHERE key = 'aiot';
  IF t IS NULL THEN RAISE EXCEPTION '0055: team.key = aiot 행이 없다'; END IF;
  ALTER TABLE pf_contact ADD COLUMN IF NOT EXISTS team_id INTEGER REFERENCES team(id);
  EXECUTE format('ALTER TABLE pf_contact ALTER COLUMN team_id SET DEFAULT %s', t);
  UPDATE pf_contact SET team_id = t WHERE team_id IS NULL;
  ALTER TABLE pf_contact ALTER COLUMN team_id SET NOT NULL;
  CREATE INDEX IF NOT EXISTS idx_pf_contact_team ON pf_contact (team_id);
END $$;
