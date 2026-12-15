-- 롤백: 0054 — 플랫폼 현황 표를 지운다(기존 표는 건드리지 않았다). 원본은 플랫폼 RDS 에 있으니 다시 받으면 된다.
DROP TABLE IF EXISTS pf_score;
DROP TABLE IF EXISTS pf_daily;
DROP TABLE IF EXISTS pf_kit;
DROP TABLE IF EXISTS pf_class;
DROP TABLE IF EXISTS pf_pass;
DROP TABLE IF EXISTS pf_user;
DROP TABLE IF EXISTS pf_import;
