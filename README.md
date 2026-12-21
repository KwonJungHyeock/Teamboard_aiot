# 팀보드 (TeamBoard)

AIoT 교육플랫폼 사업팀(ROBODYNE SYSTEMS)의 메인 업무 관리 도구. 팀원마다 AI 부사수를 두고,
목표·업무·시그널·월간 보고를 자체 DB에서 관리하며 확정본만 Notion에 미러합니다.

핵심 컨셉: **부사수(LLM) 초안 → 사수(담당자) 승인 → Notion 팀 업무 타임라인 기록**.
초안·중간상태는 자체 DB에만 저장하고, 승인된 확정본만 Notion에 씁니다.

> 📄 **기준 문서**: [`docs/SPEC.md`](docs/SPEC.md) (v1.1) 가 유일한 기준이며, Phase 지침은
> [`docs/CHANGE-GUIDE.md`](docs/CHANGE-GUIDE.md) 입니다.
> 디자인 기준은 **MD-P-2026-019/020 규격**(중성 톤 토큰 — `lib/theme.css`, `app/design.css`)이며,
> [`docs/archive/prototype-v0.3/index.html`](docs/archive/prototype-v0.3/index.html) 은
> **구버전 참고용(v0.3, 다크 토큰. 현행 기준 아님)** 입니다.
> 초기 3화면 구조 문서는 `docs/archive/` 로 보관되었습니다.
>
> 📁 **문서 폴더 규칙·문서번호 체계**는 [`docs/README.md`](docs/README.md) 를 따릅니다.
> 지시서는 `docs/orders/`, 보고서는 `docs/reports/` 입니다. 캡처 · 사진은 저장소에 넣지 않습니다. 코드 자리는 [`docs/STRUCTURE.md`](docs/STRUCTURE.md).

## 화면

| 경로 | 화면 | 접근 |
|------|------|------|
| `/` | 홈 대시보드 — 지표 4종·팀 타임라인(2층 레인)·이번 달 목표·마감 임박·시그널·허들 | 전원 |
| `/calendar` | 캘린더 (일·주·월 2층 레인) | 전원 |
| `/tasks` | 업무 목록 (인박스·필터·상세·목표 연결) | 전원 |
| `/goals` | 목표 트리 (연간·분기·월, 보관함) | 전원 |
| `/projects` | 전체 프로젝트 인덱스 (카드 그리드) | 전원 |
| `/projects/[id]` | 프로젝트 상세 (개요·목표·업무·자료) | 전원 |
| `/signals` | 시그널 (결정·확인·메모·리스크, 생명주기) | 전원 |
| `/huddle` | 허들 (메모→결정 흐름) | 전원 |
| `/reports` | 월간 보고 (집계·문장화·승인·PDF) | 팀장 |
| `/members` | 구성원·계정 발급 | 팀장 |
| `/assistant` | 내 부사수 (위임·승인 게이트·설정) | 전원 |
| `/settings` | Notion 연동 범위 설정 | 팀장 |
| `/timeline` | Notion 타임라인 (보조, 읽기) | 전원 |

## 기술 스택

- Next.js 14 (App Router) + TypeScript — Vercel 배포
- Postgres (`lib/core/db.ts`로 추상화) — Neon(Vercel Storage) 사용
- LLM (`lib/ai/llm.ts`) — 부사수 초안·보고 문장화. OpenAI(`gpt-5.1`) 또는 Claude(`claude-opus-4-8`)
  중 설정된 키에 따라 자동 선택, 키가 없으면 데모(mock) 모드
- Notion API — 서버 API Routes에서만 호출, 승인 게이트 단일 경로로만 쓰기

## 실행

```bash
npm install
cp .env.example .env.local   # 환경변수 채우기
npm run db:init              # 마이그레이션 전량 + 운영 시드 (팀원 3인 + 부사수 + 프로젝트 + config)
npm run db:seed-demo         # (선택) 데모 데이터 — 화면 검수용
npm run dev                  # 개발 서버
```

프로덕션 빌드: `npm run build && npm start`.

## 환경변수

| 변수 | 설명 |
|------|------|
| `DATABASE_URL` | Postgres 연결 문자열 (Vercel Neon 통합 시 자동 주입) |
| `AUTH_SECRET` | 세션 서명용 랜덤 문자열 (`openssl rand -hex 32`) |
| `ANTHROPIC_API_KEY` | Claude 키 (서버 전용). 없으면 AI 기능이 꺼진다 |
| `ANTHROPIC_MODEL` | (선택) 모델 오버라이드 |
| `NOTION_TOKEN` | "팀 업무 타임라인" DB에 연결된 Notion 통합 토큰 (승인 기록용) |
| `NOTION_TIMELINE_DS_ID` | 타임라인 data_source_id (기본값 내장) |
| `SEED_DEFAULT_PASSWORD` | 시드 시 새 계정 초기 비밀번호 (없으면 무작위로 만들어 한 번 찍는다). 직원 실제 이메일 · Notion id 는 `scripts/db/seed-team.local.json`(커밋 안 함)에 `{"이름": {"email": "…", "notionUserId": "…"}}` |

## 도메인 요약

- **Actor 모델**: 사람과 부사수를 `actor` 하나로 통합(`type` 구분). 에이전트는 제안만, 확정은 사람.
- **목표**: 연간 → 분기 → 월. 월 목표에만 Task 연결, 상위는 집계. 진척 = `done/(연결−dropped)`.
- **시그널**: decision/review/memo/risk. 생명주기 open → discussing → decided → resolved/archived.
  허들은 `signal.huddle_at`로 조회(scope는 가시성 전용).
- **월간 보고**: `lib/report.ts`가 DB에서 집계(수치 확정), LLM은 문장화만. 기존 승인 게이트 재사용.
- **권한**: 일반 업무·시그널은 member 전권, 단 proposed 승인·decision 종결은 담당자/lead로 제한.

## 보안 원칙

- Notion 토큰·LLM 키는 서버 환경변수에만 존재, 클라이언트 노출 없음
- 승인 게이트 우회 불가 — Notion 쓰기는 `/api/drafts/[id]/approve`·`/api/reports/[id]/approve` 뿐
- 하드 삭제 없음 — 모두 소프트 삭제(`is_active=false`)로 이력 보존
- 모든 생성·수정·승인·반려·설정 변경은 `activity_log`에 기록
- 비활성 계정(`is_active=false`)의 기존 세션은 서버측 라이브 검증으로 즉시 무효화(다음 페이지 접근 시 로그인으로)

## 운영 전환 순서 (반드시 이 순서로)

순서가 어긋나면 DB를 두 번 초기화하게 됩니다. 특히 **시드 이메일 교체(3)는 DB 초기화(5)보다 먼저**여야 합니다.

| # | 단계 | 건너뛰면? |
|---|---|---|
| 1 | **Notion 통합 토큰 발급** (워크스페이스 소유자 권한, 리드타임 김) | 승인 시 Notion 페이지 생성이 전부 실패 |
| 2 | **Notion DB 속성 허용값 확인** — 토큰 등록 후 `GET /api/admin/verify-notion-schema` 로 대조 | 운영 첫날 승인 시 "선택지 없음"으로 실패, 대응 비용 큼 |
| 3 | **`scripts/db/init-db.mjs`의 업무메일 + Notion person ID 교체 → 커밋 → 배포** (초기화 *전에*) | 초기화 후 바꾸면 재초기화 필요 |
| 4 | **Vercel 환경변수 등록**: `NOTION_TOKEN` / `ANTHROPIC_API_KEY` / `ALLOW_DB_INIT=true` | 키 없으면 AI 꺼짐, `ALLOW_DB_INIT` 없으면 초기화 라우트 404 |
| 5 | **`curl POST /api/admin/init-db`** (헤더 `x-admin-secret`=`AUTH_SECRET`) → 프로덕션 초기화 | DB가 비어 로그인·화면 미동작 |
| 6 | **임시 라우트(`app/api/admin/*`) + `ALLOW_DB_INIT` 즉시 제거 → 커밋** | 초기화·검증 라우트 계속 노출 |
| 7 | **팀원 초기 비밀번호 전달** (최초 로그인 시 변경 강제) | 팀원 로그인 불가 |

`/api/admin/*` 라우트는 이중 잠금(환경변수 `ALLOW_DB_INIT=true` + 헤더 `x-admin-secret`)이며, 미충족 시 404로 존재를 숨깁니다.

## Notion 타임라인 DB 속성 (승인 → 기록 시 사용)

실제 Notion DB 스키마(2026-07 확인)와 일치. 코드 폴백 단일 소스는 `lib/notion-schema.ts`이며,
실제 선택지는 Notion에서 동적 조회해 캐시합니다(팀장이 Notion 속성값을 바꿔도 재배포 불필요).

| 속성 | 타입 | 허용값 |
|---|---|---|
| 업무명 | title | (초안 제목 — `[업무 구분]` 접두어 자동 삽입, 중복 방지) |
| 업무 구분 | **미확정(select/multi_select)** | 기타 · R&D · 플랫폼 · 연구소 · 디자인 · 교육자료 · 현장실습교육 |
| 상태 | **status** | 대기 · 진행 · 완료 (status 타입 — API로 옵션 추가/삭제 불가, 이름만 지정) |
| 우선순위 | select | High · Mid · Low |
| 업무유형 | select | 팀업무 · 개인업무 · 상시업무 |
| 담당자 | people | (account.notion_user_id 매핑) |
| 시작일 / 종료일 | date | (업무 기간 — 시작일·종료일 별개 속성) |
| 메모 | rich_text | (초안 한 줄 요약 — 목록 뷰용) |

> "구분"(팀 메인/개인 상시) 속성은 실제 DB에 없어 전송하지 않습니다.
> **"업무 구분"의 select/multi_select 여부는 스크린샷으로 확정 불가**하므로, 페이로드는 Notion에서 조회한 **실제 타입으로 분기**합니다(`buildPropertyValue`). 타입 확정 전(토큰·캐시 없음)에는 승인이 "스키마 새로고침을 실행하세요" 안내로 안전하게 막힙니다. 데이터 모델은 `workAreas: string[]` 배열로 유지되어 어느 타입이든 코드 변경이 없습니다. `/settings`의 "Notion 스키마 새로고침"으로 캐시를 갱신하며, 타입·값 변경 시 drift 경고가 표시됩니다.
