-- 예산 시즌 연락 (2026-12-21) — 「연락할 회원」에 학교 예산 시즌(11~1월) 묶음을 더한다.
--   pf_contact.kind 에 'budget' 을 허용하는 것뿐이다(제약을 넓힘 · 데이터는 안 건드림).
-- 되돌리기: db/migrations/rollback/0070_contact_budget_down.sql
ALTER TABLE pf_contact DROP CONSTRAINT IF EXISTS pf_contact_kind_check;
ALTER TABLE pf_contact ADD CONSTRAINT pf_contact_kind_check
  CHECK (kind IN ('expiring', 'budget', 'unstarted', 'idle_paid', 'new', 'other'));
