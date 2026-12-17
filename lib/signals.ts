

/**
 * 시그널 가시성 WHERE 절 — 뷰어 id 플레이스홀더를 받아 조건 문자열을 만든다.
 *   private : 작성자 본인만
 *   review  : 작성자 + 대상(target_actor) + lead
 *   그 외   : 팀 전체
 * lead는 review까지 볼 수 있어야 하므로 뷰어 role을 서브쿼리로 확인한다.
 */
export function signalVisibilityClause(viewerParam: string): string {
  return `(
    (s.scope <> 'private' AND s.type <> 'review')
    OR (s.scope = 'private' AND s.author_id = ${viewerParam})
    OR (s.type = 'review' AND (
          s.author_id = ${viewerParam}
          OR s.target_actor_id = ${viewerParam}
          OR EXISTS (SELECT 1 FROM account acc WHERE acc.actor_id = ${viewerParam}
                       AND acc.role IN ('admin', 'lead'))
       ))
  )`;
}
