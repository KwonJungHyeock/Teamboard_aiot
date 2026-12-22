-- 유료 전환 후보 연락 (2026-12-22): 「연락할 회원」에 유료 전환 후보 묶음을 더한다.
--   pf_contact.kind 에 'convert' 를 허용하는 것뿐이다(제약을 넓힘 · 데이터는 안 건드림).
-- 되돌리기: db/migrations/rollback/0074_contact_convert_down.sql
ALTER TABLE pf_contact DROP CONSTRAINT IF EXISTS pf_contact_kind_check;
ALTER TABLE pf_contact ADD CONSTRAINT pf_contact_kind_check
  CHECK (kind IN ('expiring', 'budget', 'convert', 'unstarted', 'idle_paid', 'new', 'other'));
