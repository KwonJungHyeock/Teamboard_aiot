-- 고객상담 손보기 (2026-12 점검) — 업무로 한 번만 등록 · 다음 연락일 아침 알림.
--
--   consult.task_id      「업무로 등록」으로 만든 업무. 있으면 다시 만들지 않고 그 업무를 연다
--   consult.reminded_on  다음 연락일 알림을 보낸 날 — 하루에 두 번 보내지 않는다
--
-- 칸 더하기뿐이다(비파괴).

ALTER TABLE consult ADD COLUMN IF NOT EXISTS task_id     INTEGER REFERENCES task(id);
ALTER TABLE consult ADD COLUMN IF NOT EXISTS reminded_on DATE;
CREATE INDEX IF NOT EXISTS idx_consult_next ON consult (next_on) WHERE is_active AND next_on IS NOT NULL;
