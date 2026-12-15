-- 회의 손보기 (2026-12 점검) — 지우기 · 이름 고치기 · 자동 끝내기 · 회의 예약 · 회의록 문서.
--
--   meeting.is_active     실수로 연 회의를 지운다(소프트). 목록 · 결정 찾기에서 빠진다
--   meeting.doc_page_id   끝낼 때 만든 「문서 › 회의록」 페이지
--   meeting.ended_auto    아무도 없어 저절로 끝난 회의(몇 시간 넘게 아무도 없을 때)
--   event.is_meeting      「회의 예약」 — 시간 · 참석자가 있는 일정. 그 시간에 홈 · 회의에서 바로 연다
--   event.meeting_id      예약으로 연 회의(한 번만 연다)
--   event_participant.is_active  참석자에서 뺀 사람(줄은 남긴다)
--   doc_page.system_key   앱이 만든 묶음 페이지(예: 'meetings' = 「회의록」). 살아 있는 것 하나만
--
-- 모두 칸 더하기 · 색인뿐이다(비파괴).

ALTER TABLE meeting ADD COLUMN IF NOT EXISTS is_active   BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE meeting ADD COLUMN IF NOT EXISTS doc_page_id INTEGER REFERENCES doc_page(id);
ALTER TABLE meeting ADD COLUMN IF NOT EXISTS ended_auto  BOOLEAN NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS idx_meeting_title ON meeting (started_at DESC) WHERE is_active;

ALTER TABLE event ADD COLUMN IF NOT EXISTS is_meeting BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE event ADD COLUMN IF NOT EXISTS meeting_id INTEGER REFERENCES meeting(id);
ALTER TABLE event_participant ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT true;
CREATE INDEX IF NOT EXISTS idx_event_meeting ON event (start_at) WHERE is_meeting AND is_active;

ALTER TABLE doc_page ADD COLUMN IF NOT EXISTS system_key TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS uq_doc_page_system_key ON doc_page (system_key) WHERE is_active AND system_key IS NOT NULL;
