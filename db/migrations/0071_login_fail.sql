-- 로그인 시도 제한 (2026-12-21) — 틀린 로그인만 한 줄씩 남긴다. 성공은 남기지 않는다.
--   who = 적은 이메일의 sha256(이메일 원문은 남기지 않는다) · ip = 요청 주소(x-forwarded-for 첫 칸).
--   같은 이메일 15분 5번 · 같은 주소 15분 20번 넘게 틀리면 잠시 막는다(lib/login-limit.ts).
-- 되돌리기: db/migrations/rollback/0071_login_fail_down.sql
CREATE TABLE IF NOT EXISTS login_fail (
  id BIGSERIAL PRIMARY KEY,
  who TEXT NOT NULL,
  ip TEXT NOT NULL DEFAULT '',
  at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS login_fail_who_at ON login_fail (who, at);
CREATE INDEX IF NOT EXISTS login_fail_ip_at ON login_fail (ip, at);
