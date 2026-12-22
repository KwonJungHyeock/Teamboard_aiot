-- 0075 되돌리기 — 카페24 품목 표를 지운다(다시 연결하면 카페24에서 다시 받을 수 있는 값뿐이다).
--   연결 토큰 · 상품 짝(config 의 cafe24_auth · cafe24_products)은 건드리지 않는다.
DROP INDEX IF EXISTS cafe24_item_product_at;
DROP TABLE IF EXISTS cafe24_item;
