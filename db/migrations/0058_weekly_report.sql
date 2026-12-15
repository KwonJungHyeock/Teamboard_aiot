-- 주간 보고 — 월간 보고(0042)와 같은 표에 「주」 단위를 함께 담는다 (2026-12 점검 반영).
--
-- ── 무엇이 바뀌나 ─────────────────────────────────────────────────
--
-- monthly_report.month 칸은 지금까지 `YYYY-MM` 만 받았다. 이제 `WYYYY-MM-DD`(그 주 월요일)도 받는다.
--   · 쓰기 · 내기 · 회수 · 팀장 확인 · 알림은 월간과 같은 길을 그대로 쓴다(사람 한 명 · 기간 하나에 한 편).
--   · `W` 로 시작하게 한 까닭 — 문자열로 달 범위를 고르는 곳(`month BETWEEN '2026-10' AND '2026-12'`)에
--     주간 행이 섞이지 않는다(`W` 는 숫자보다 뒤에 정렬된다).
--
-- 비파괴: 검사 조건을 **넓히기만** 한다. 행은 건드리지 않는다.

ALTER TABLE monthly_report DROP CONSTRAINT IF EXISTS monthly_report_month_check;
ALTER TABLE monthly_report ADD CONSTRAINT monthly_report_month_check
  CHECK (month ~ '^\d{4}-(0[1-9]|1[0-2])$' OR month ~ '^W\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$');
