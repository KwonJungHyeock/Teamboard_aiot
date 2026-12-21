-- 0069 되돌리기 — 회의 예약의 안건 칸을 뺀다(적어 둔 안건도 사라진다. 꼭 필요할 때만).
ALTER TABLE event DROP CONSTRAINT IF EXISTS event_agenda_len;
ALTER TABLE event DROP COLUMN IF EXISTS agenda;
