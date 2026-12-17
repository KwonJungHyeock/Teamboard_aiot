-- 플랫폼 고객 정보 접속기록 (2026-12-17 개인정보 점검) — 누가 · 언제 · 무엇을 봤나.
--   업무관리는 플랫폼 회원 정보(이름 · 이메일 · 학교) 사본을 둔다 → 개인정보처리시스템 접속기록을 남긴다.
--   what: 'view'(인사이트 화면이 회원 목록을 받음) · 'email'(전체 이메일을 엶 — pf_contact 'opened' 와 같은 일).
--   보관: 지우는 길을 만들지 않는다(최소 1년 이상 보관). 지우기 없음(기록).
-- 되돌리기: db/migrations/rollback/0067_pf_access_log_down.sql
CREATE TABLE IF NOT EXISTS pf_access_log (
  id        BIGSERIAL PRIMARY KEY,
  actor_id  INTEGER NOT NULL REFERENCES actor(id),
  what      TEXT NOT NULL CHECK (what IN ('view', 'email')),
  ref       INTEGER,
  full_email BOOLEAN NOT NULL DEFAULT false,
  at        TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_pf_access_log_at ON pf_access_log (at DESC);
CREATE INDEX IF NOT EXISTS idx_pf_access_log_actor ON pf_access_log (actor_id, at DESC);
