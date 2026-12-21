-- 현황 10분 묶음 (2026-12-21) — 오늘 가입 · 지금 열린 수업 · 오늘 결제. 새벽 묶음(pf_import · pf_user …)과 따로 둔다.
--   한 줄만 둔다(id = 1). 새 묶음이 오면 그 줄을 갈아 쓴다 — 오래된 묶음은 409 로 돌려보낸다.
--   이름 · 이메일 · 연락처는 받지 않는다(회원 번호 · 학교 이름까지). 받기: app/api/ed/platform/now/route.ts
--   되돌리기: db/migrations/rollback/0073_pf_live_down.sql
CREATE TABLE IF NOT EXISTS pf_live (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  taken_at TIMESTAMPTZ NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  data JSONB NOT NULL
);
