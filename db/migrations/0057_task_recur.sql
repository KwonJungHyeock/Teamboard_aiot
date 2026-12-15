-- 반복 업무 (2026-12 점검) — 매주 · 매월 되풀이하는 일.
--
--   · recur: NULL(반복 없음) · 'weekly' · 'monthly'. 최상위 업무에만 둔다(체크리스트 항목은 API 가 막는다).
--   · 반복 업무를 완료하면 서버가 다음 회차를 하나 만든다(lib/task-recur.ts).
--     새 회차의 recur_from = 끝낸 회차 번호. 같은 회차에서 두 번 만들어지지 않게 유일 인덱스로 막는다
--     (완료 → 되돌림 → 다시 완료여도 다음 회차는 하나).
--   · 반복을 끄면 recur 만 NULL 로 — 이미 만든 회차는 그대로 둔다.

ALTER TABLE task ADD COLUMN IF NOT EXISTS recur TEXT;
ALTER TABLE task ADD COLUMN IF NOT EXISTS recur_from INTEGER REFERENCES task(id);
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'task_recur_check') THEN
    ALTER TABLE task ADD CONSTRAINT task_recur_check CHECK (recur IS NULL OR recur IN ('weekly', 'monthly'));
  END IF;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS task_recur_from_uq ON task (recur_from) WHERE recur_from IS NOT NULL;
