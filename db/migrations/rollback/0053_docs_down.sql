-- 롤백: 0053 — 문서 표 둘을 지운다(기존 표는 건드리지 않았다). 지우기 전에 내용을 내려받아 둘 것.
DROP TABLE IF EXISTS doc_row;
DROP TABLE IF EXISTS doc_page;
