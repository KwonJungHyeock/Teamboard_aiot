-- 저장한 조건(saved_view) 지우기를 소프트 삭제로 — 2026-12 점검 (지움은 is_active = false, 줄은 남긴다)
-- 비파괴: 열 하나 추가만.
ALTER TABLE saved_view ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true;
