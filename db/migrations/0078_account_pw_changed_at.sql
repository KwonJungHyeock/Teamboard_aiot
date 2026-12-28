-- 비밀번호를 바꾼 때 (2026-12-28 전체 점검) — 바꾸기 전에 로그인한 다른 기기를 끊으려고.
--   토큰의 「처음 로그인한 때」가 이 값보다 앞이면 그 세션은 받지 않는다(lib/core/auth.ts). NULL = 바꾼 적 없음.
-- 되돌리기: db/migrations/rollback/0078_account_pw_changed_at_down.sql
ALTER TABLE account ADD COLUMN IF NOT EXISTS pw_changed_at TIMESTAMPTZ;
