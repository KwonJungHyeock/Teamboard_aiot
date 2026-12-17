-- 0066 되돌리기 — 응대 시간 칸을 뺀다(남긴 분 기록도 사라진다. 꼭 필요할 때만).
ALTER TABLE consult_note DROP CONSTRAINT IF EXISTS consult_note_minutes_range;
ALTER TABLE pf_contact DROP CONSTRAINT IF EXISTS pf_contact_minutes_range;
ALTER TABLE consult_note DROP COLUMN IF EXISTS minutes;
ALTER TABLE pf_contact DROP COLUMN IF EXISTS minutes;
