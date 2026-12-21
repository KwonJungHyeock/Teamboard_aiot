# 코드 지도 — 새 파일은 어디에 두나 (2026-12-21)

**원칙: 메뉴 = 폴더.** 화면 메뉴(홈 · 업무 · 회의 · 보고 · 문서 · 인사이트 · 계정)가 `components/` 와 `lib/` 의 폴더 이름이다.
메뉴에 안 속하는 것만 공용 폴더(`core` · `files` · `ai` · `nav` · `activity` · `common` · `shell`)에 둔다.

검사: `node scripts/audit/structure-audit.mjs` 가 0건이어야 올린다(CI 도 돌린다). 한 번에 다 돌리려면 `npm run check`.

## 언어별 자리

| 언어 | 자리 | 무엇 |
| --- | --- | --- |
| TSX · TS (화면 주소) | `app/` | Next 주소 파일만 — `page` · `layout` · `route` · `error` … 와 `_` 로 시작하는 도우미 |
| TSX (화면 부품) | `components/<영역>/` | 화면 하나 = 대문자 파일(`Tasks.tsx`), 작은 부품 · 훅 = 소문자-줄표(`flow-spine.tsx`) |
| TS (규칙 · 서버) | `lib/<영역>/` | 계산 · DB · 권한. 화면(`components` · `app`)을 부르지 않는다 |
| CSS | `styles/` | 영역 이름 그대로(`tasks.css`). 공통은 `base.css` · `skin.css` |
| SQL (스키마) | `db/migrations/` | 번호 순 · 지우지 않는 것만. 되돌림은 `rollback/` |
| SQL (한 번 돌리는 것) | `scripts/db/sql/<회차>/` | 조사(SELECT)와 고침을 파일 머리에 밝힌다. 이미 돌린 고침은 `archive/` 로 |
| MJS (도구) | `scripts/<종류>/` | 아래 표 |
| 글 | `docs/` | 규칙 문서는 루트, 회차 메모는 `notes/`. 캡처 · 사진은 넣지 않는다 |

## 영역 폴더

| 영역 | `components/` | `lib/` |
| --- | --- | --- |
| 홈 | `home/` 달력 · 팀 소개 | `home/` 달력 · 일정 시각 · 달력 구독 · 팀 소개 |
| 업무 | `work/` 내 업무 · 전체 업무 · 팀원 · 목표 · 업무 창 | `work/` 업무 규칙 · 진척 · 권한 · 목록 조건 · 팀원 현황 |
| 목표 | (업무 화면 안) | `goals/` 목표 트리 · 계층 · 스냅샷 |
| 회의 | `meeting/` | `meeting/` |
| 보고 | `report/` 업무일지 · 월간 · 팀 실적 | `report/` |
| 문서 | `docs/` | `docs/` |
| 인사이트 | `insight/` 핵심 지표 · 분석 · 전체 데이터 · 고객 응대 · 차트 | `insight/` 플랫폼 숫자 · 계산 · 상담 · 지표 정의 |
| 계정 | `account/` 내 정보 · 구성원 · 설정 | (core · work 에) |
| 공용 | `common/` api · 훅 · 고르기 부품 · `shell/` 머리 · 바탕 · 에이전트 | `core/` db · 인증 · api · 타입 · 시간 · 오류 기록 · `files/` 저장소 · 엑셀 · CSV · `ai/` Claude · `nav/` 주소 · 메뉴 · 막음 · `activity/` 활동 · 알림 |

## scripts 종류

| 폴더 | 무엇 | 언제 |
| --- | --- | --- |
| `audit/` | 파일만 읽는 검사(구조 · 모션 · 권한 호출 · 이름 · 겹친 단추 · 검사기 자신) | 언제든 · CI |
| `screen/` | 화면을 열어 재는 검사(look-audit · 밀도 · 실측 · 캡처) | 화면을 바꿨을 때 · 로컬 DB |
| `walk/` | 기능을 끝까지 밟아 보는 검사 · 전량 실행기(suite) | 큰 변경 뒤 · 로컬 DB 전용 |
| `db/` | DB 만들기 · 시드 · 배포 때 마이그레이션 · 일회성 SQL | 설치 · 배포 |
| `lib/` | 검사들이 같이 쓰는 도우미(로컬 잠금 · 테스트 계정 · 캡처) | 직접 안 돌린다 |

## 새로 만들 때

1. **영역부터 정한다.** 어느 메뉴의 일인가 → 그 폴더. 여러 메뉴가 같이 쓰면 공용 폴더.
2. **이름에 영역을 다시 적지 않는다.** `lib/insight/calc.ts` (○) · `lib/insight/platform-calc.ts` (✕).
3. **가져오기는** `components` · `app` 에서 다른 폴더면 `@/…`, 같은 폴더면 `./`. CSS 는 `@/styles/…`.
   `lib` 안에서는 상대 경로(`./` · `../`)만 — 검사기가 lib 파일을 tsc 로 따로 컴파일해서 `@/` 를 못 푼다.
4. **안 쓰게 된 것은 그 자리에서 지운다.** 「나중에 쓸지도」는 남기지 않는다 — git 에 남아 있다. 검사 ③ · ④ 가 잡는다.
5. **새 영역 폴더**가 꼭 필요하면 `scripts/audit/structure-audit.mjs` 의 `AREAS` 와 이 문서의 표를 같은 커밋에서 고친다.
6. **CSS 클래스 이름**은 그대로 둔다(`ed-…`, `cx-…`). 파일 자리만 정해져 있다.

## 옛 경로

2026-12-21 에 `lib/` 평면 100개 · `components/ed/` · `app/ed-*.css` · `scripts/*.mjs` 를 위 자리로 옮겼다.
`docs/orders` · `docs/reports` · `docs/audit` · `docs/archive` · `docs/notes` 의 옛 기록은 **옛 경로 그대로** 둔다(그때의 기록이다).
옛 경로 → 새 경로는 `git log --follow <새 경로>` 로 따라간다. 자주 찾는 것:

| 옛 | 새 |
| --- | --- |
| `lib/db.ts` · `lib/auth.ts` · `lib/api.ts` · `lib/types.ts` | `lib/core/…` |
| `lib/home.ts` (날짜 도우미) · `lib/ed/core.ts` | `lib/core/time.ts` · `lib/core/rules.ts` |
| `lib/platform*.ts` | `lib/insight/…` (`platform-calc` → `calc`) |
| `lib/task-*.ts` · `lib/progress.ts` · `lib/v3/tasks.ts` | `lib/work/…` (`v3/tasks` → `list`) |
| `lib/v3/routes.ts` · `lib/v3/nine.ts` | `lib/nav/routes.ts` · `lib/nav/menu.ts` |
| `components/ed/screens/X.tsx` | `components/<영역>/X.tsx` |
| `components/ed/ui.tsx` · `data.ts` | `components/common/…` |
| `app/ed-x.css` · `app/ed.css` | `styles/x.css` · `styles/base.css` |
| `scripts/look-audit.mjs` | `scripts/screen/look-audit.mjs` |
