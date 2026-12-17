-- 롤백: 0067 — 접속기록 표를 지운다(지우기 전에 내려받아 둘 것. 법정 보관 기간 확인 후에만).
DROP TABLE IF EXISTS pf_access_log;
