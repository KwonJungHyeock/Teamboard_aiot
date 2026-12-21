-- 회의 예약에 안건 (2026-12 3차) — 예약할 때 안건을 미리 적어 두면, 그 예약으로 회의를 열 때 안건 줄로 들어간다.
--   event 에 agenda 칸 하나만 더한다(한 줄에 안건 하나). 비워도 된다(옛 예약은 NULL).
-- 되돌리기: db/migrations/rollback/0069_event_agenda_down.sql
ALTER TABLE event ADD COLUMN IF NOT EXISTS agenda TEXT;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'event_agenda_len') THEN
    ALTER TABLE event ADD CONSTRAINT event_agenda_len CHECK (agenda IS NULL OR length(agenda) <= 2000);
  END IF;
END $$;
