-- 플랫폼 현황 — 사람별 날짜 활동(수집 v1.1). 하루 접속 · 수업 숫자에서 내부 계정(직원 · 테스트)을 빼려고 받는다.
-- 비파괴: 새 표 하나. 다른 pf_* 표처럼 거울이다(받을 때마다 통째로 갈아 끼운다).
CREATE TABLE IF NOT EXISTS pf_activity (
  d DATE NOT NULL,
  user_id INTEGER NOT NULL,
  logins INTEGER NOT NULL DEFAULT 0,
  sessions INTEGER NOT NULL DEFAULT 0,
  minutes INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (d, user_id)
);

DO $$
DECLARE t INTEGER;
BEGIN
  SELECT id INTO t FROM team WHERE key = 'aiot';
  IF t IS NULL THEN RAISE EXCEPTION '0065: team.key = aiot 행이 없다'; END IF;
  ALTER TABLE pf_activity ADD COLUMN IF NOT EXISTS team_id INTEGER REFERENCES team(id);
  EXECUTE format('ALTER TABLE pf_activity ALTER COLUMN team_id SET DEFAULT %s', t);
  UPDATE pf_activity SET team_id = t WHERE team_id IS NULL;
  ALTER TABLE pf_activity ALTER COLUMN team_id SET NOT NULL;
  CREATE INDEX IF NOT EXISTS idx_pf_activity_team ON pf_activity (team_id);
END $$;
