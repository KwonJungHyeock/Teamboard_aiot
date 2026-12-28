-- 0078 되돌리기 — 비밀번호를 바꾼 때 칸을 지운다(지우면 「바꾼 적 없음」으로 읽혀 옛 세션이 다시 통한다).
ALTER TABLE account DROP COLUMN IF EXISTS pw_changed_at;
