-- 카페24 K 주문의 구매자 (2026-12-22 대표 결정) — 팀원이 누가 샀는지 알아보도록 회원 아이디 · 이메일 · 주문자 이름 · 주문번호를 둔다.
--   K-1 · K-2 · K-3 가 든 주문만 넣는다(lib/insight/cafe24.ts syncCafe24). 전화 · 주소는 받지 않는다.
--   화면은 팀원만 — 뷰어 · Claude 세션은 구매 숫자부터 못 본다(buyView mustSee).
-- 되돌리기: db/migrations/rollback/0077_cafe24_order_down.sql
CREATE TABLE IF NOT EXISTS cafe24_order (
  order_key  TEXT PRIMARY KEY,
  order_id   TEXT NOT NULL DEFAULT '',
  member_id  TEXT NOT NULL DEFAULT '',
  email      TEXT NOT NULL DEFAULT '',
  name       TEXT NOT NULL DEFAULT '',
  synced_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
