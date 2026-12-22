-- 카페24 품목에 「고른 옵션에 든 K 이름」 칸 (2026-12-22) — K-1 · K-2 · K-3 를 옵션 · 추가구성으로 산 경우도 찾으려고.
--   옵션 글 자체는 저장하지 않는다(직접 입력 옵션에 개인정보가 들어갈 수 있다). 'K-1' 같은 이름만 남는다.
-- 되돌리기: db/migrations/rollback/0076_cafe24_k_opt_down.sql
ALTER TABLE cafe24_item ADD COLUMN IF NOT EXISTS k_opt TEXT;
