-- 카페24 주문 품목 (2026-12-22) — K-1 · K-2 · K-3 구매를 따로 보려고 카페24 주문을 품목 단위로 모은다.
--   개인정보 칸이 없다: 주문자 이름 · 이메일 · 회원 아이디 · 전화 · 주소는 받는 즉시 버린다(lib/insight/cafe24.ts pickItems).
--   item_key · order_key 는 주문번호를 비밀 키로 섞은 값(HMAC)이라 카페24 주문번호로 되돌릴 수 없다.
--   연결 토큰은 config 표(cafe24_auth)에 암호화해 둔다 — 여기 없다.
-- 되돌리기: db/migrations/rollback/0075_cafe24_item_down.sql
CREATE TABLE IF NOT EXISTS cafe24_item (
  item_key     TEXT PRIMARY KEY,
  order_key    TEXT NOT NULL,
  product_no   INTEGER NOT NULL,
  product_name TEXT NOT NULL DEFAULT '',
  qty          INTEGER NOT NULL DEFAULT 0,
  amount       NUMERIC(14, 2) NOT NULL DEFAULT 0,
  status       TEXT NOT NULL DEFAULT '',
  ordered_at   TIMESTAMPTZ NOT NULL,
  paid_at      TIMESTAMPTZ,
  canceled_at  TIMESTAMPTZ,
  refunded_at  TIMESTAMPTZ,
  synced_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS cafe24_item_product_at ON cafe24_item (product_no, ordered_at DESC);
