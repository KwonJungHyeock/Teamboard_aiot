-- 롤백: 0068 — 잠금만 푼다. 보탠 칸 · 기록은 남긴다(지우지 않음).
DROP TRIGGER IF EXISTS pf_access_log_no_change ON pf_access_log;
DROP TRIGGER IF EXISTS pf_access_log_no_truncate ON pf_access_log;
DROP FUNCTION IF EXISTS pf_access_log_locked();
ALTER TABLE pf_access_log DROP CONSTRAINT IF EXISTS pf_access_log_what_check;
ALTER TABLE pf_access_log ADD CONSTRAINT pf_access_log_what_check
  CHECK (what IN ('view', 'email', 'consult_list', 'consult_open', 'consult_export', 'log_export'));
