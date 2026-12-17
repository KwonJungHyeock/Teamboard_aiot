-- 접속기록 보강 (2026-12-17 개인정보 점검 레드팀 반영)
--   ① 접속지(ip) · 단말(ua) · 건수(n) — 안전성 확보조치 기준 제8조의 접속기록 항목.
--   ② 고객상담 목록 · 상세 · 엑셀 내려받기도 기록한다.
--   ③ 기록은 고치거나 지울 수 없다(UPDATE · DELETE · TRUNCATE 막음). 사람(actor)을 지워도 기록은 남도록 참조 제약을 푼다.
--   보관: 최소 2년. 매달 관리자 화면에서 내려받아 따로 둔다.
-- 되돌리기: db/migrations/rollback/0068_access_log_detail_down.sql
ALTER TABLE pf_access_log ADD COLUMN IF NOT EXISTS ip TEXT;
ALTER TABLE pf_access_log ADD COLUMN IF NOT EXISTS ua TEXT;
ALTER TABLE pf_access_log ADD COLUMN IF NOT EXISTS n INTEGER;
ALTER TABLE pf_access_log DROP CONSTRAINT IF EXISTS pf_access_log_what_check;
ALTER TABLE pf_access_log ADD CONSTRAINT pf_access_log_what_check
  CHECK (what IN ('view', 'email', 'consult_list', 'consult_open', 'consult_export', 'log_export'));
ALTER TABLE pf_access_log DROP CONSTRAINT IF EXISTS pf_access_log_actor_id_fkey;

CREATE OR REPLACE FUNCTION pf_access_log_locked() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '접속기록은 고치거나 지울 수 없습니다';
END $$;
DROP TRIGGER IF EXISTS pf_access_log_no_change ON pf_access_log;
CREATE TRIGGER pf_access_log_no_change BEFORE UPDATE OR DELETE ON pf_access_log
  FOR EACH ROW EXECUTE FUNCTION pf_access_log_locked();
DROP TRIGGER IF EXISTS pf_access_log_no_truncate ON pf_access_log;
CREATE TRIGGER pf_access_log_no_truncate BEFORE TRUNCATE ON pf_access_log
  FOR EACH STATEMENT EXECUTE FUNCTION pf_access_log_locked();
