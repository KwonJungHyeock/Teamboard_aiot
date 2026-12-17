-- 응대 시간 (2026-12-17) — 고객 응대에 쓴 분(分)을 남겨 「고객 1명에게 드는 사람 시간」을 센다.
--   원가 조사(인사이트 기준 v1): 서버비보다 사람 시간이 실제 변동비일 가능성이 커서 기록부터 시작한다.
--   consult_note(상담 뒤 연락) · pf_contact(회원 연락) 에 minutes 칸만 더한다. 비워도 된다(옛 기록은 NULL).
-- 되돌리기: db/migrations/rollback/0066_support_minutes_down.sql
ALTER TABLE consult_note ADD COLUMN IF NOT EXISTS minutes INTEGER;
ALTER TABLE pf_contact ADD COLUMN IF NOT EXISTS minutes INTEGER;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'consult_note_minutes_range') THEN
    ALTER TABLE consult_note ADD CONSTRAINT consult_note_minutes_range CHECK (minutes IS NULL OR minutes BETWEEN 0 AND 600);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'pf_contact_minutes_range') THEN
    ALTER TABLE pf_contact ADD CONSTRAINT pf_contact_minutes_range CHECK (minutes IS NULL OR minutes BETWEEN 0 AND 600);
  END IF;
END $$;
