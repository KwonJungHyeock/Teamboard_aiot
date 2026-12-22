-- 0074 되돌리기: 제약을 예전 목록으로 좁힌다. 이미 남은 'convert' 기록은 지우지 않는다(NOT VALID, 새 줄만 막음).
ALTER TABLE pf_contact DROP CONSTRAINT IF EXISTS pf_contact_kind_check;
ALTER TABLE pf_contact ADD CONSTRAINT pf_contact_kind_check
  CHECK (kind IN ('expiring', 'budget', 'unstarted', 'idle_paid', 'new', 'other')) NOT VALID;
