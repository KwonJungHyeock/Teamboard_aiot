-- 롤백: 0052 — 고객상담 표 둘을 지운다(기존 표는 건드리지 않았다). 지우기 전에 엑셀로 내려받아 둘 것.
DROP TABLE IF EXISTS consult_note;
DROP TABLE IF EXISTS consult;
