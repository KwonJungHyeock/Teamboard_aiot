-- 화면 · 서버 오류 기록 (2026-12-21) — 지금까지는 오류가 나도 아무 데도 남지 않았다(Vercel 로그는 짧게만 남는다).
--   source = 'screen'(화면이 그리다 멈춤, 로그인한 사람이 보냄) | 'api'(서버가 500 을 돌려줌)
--   path 는 물음표 뒤(검색어 등)를 뺀 주소 · message 는 500자까지 · 같은 오류는 하루 안에서 한 줄로 묶고 n 을 올린다.
--   읽기: docs/RUNBOOK.md §6 「오류 기록 보기」. 되돌리기: db/migrations/rollback/0072_app_error_down.sql
CREATE TABLE IF NOT EXISTS app_error (
  id BIGSERIAL PRIMARY KEY,
  source TEXT NOT NULL,
  actor_id INTEGER,
  path TEXT NOT NULL DEFAULT '',
  message TEXT NOT NULL DEFAULT '',
  digest TEXT NOT NULL DEFAULT '',
  n INTEGER NOT NULL DEFAULT 1,
  at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS app_error_last_at ON app_error (last_at DESC);
CREATE INDEX IF NOT EXISTS app_error_same ON app_error (source, path, digest, last_at);
