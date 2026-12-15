-- 달력 앱 연결(.ics 구독 주소) — 2026-12 점검.
--
-- 구글 · 아이폰 달력은 로그인할 수 없어서 주소 안의 비밀 열쇠로 그 사람을 알아본다.
-- 열쇠 자체는 저장하지 않는다(sha256 만). 주소는 만들 때 한 번만 보인다.
-- 새로 만들면 예전 주소는 바로 끊긴다. 「연결 끊기」는 revoked_at 을 찍는다(지우지 않는다).
-- 담는 것: 팀 일정 · 그 사람의 업무 기한뿐 — 고객상담 · 고객 정보는 담지 않는다.

CREATE TABLE IF NOT EXISTS calendar_feed (
  id           SERIAL PRIMARY KEY,
  actor_id     INTEGER     NOT NULL REFERENCES actor(id),
  token_hash   TEXT        NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_used_at TIMESTAMPTZ,
  revoked_at   TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_calendar_feed_hash ON calendar_feed (token_hash);
CREATE UNIQUE INDEX IF NOT EXISTS uq_calendar_feed_live ON calendar_feed (actor_id) WHERE revoked_at IS NULL;

DO $$
DECLARE t INTEGER;
BEGIN
  SELECT id INTO t FROM team WHERE key = 'aiot';
  IF t IS NULL THEN
    RAISE EXCEPTION '0062: team.key = aiot 행이 없다 (0036 이 덜 돌았다)';
  END IF;
  ALTER TABLE calendar_feed ADD COLUMN IF NOT EXISTS team_id INTEGER REFERENCES team(id);
  EXECUTE format('ALTER TABLE calendar_feed ALTER COLUMN team_id SET DEFAULT %s', t);
  UPDATE calendar_feed SET team_id = t WHERE team_id IS NULL;
  ALTER TABLE calendar_feed ALTER COLUMN team_id SET NOT NULL;
END $$;
