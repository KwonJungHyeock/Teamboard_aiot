// 상단 메뉴와 「열린 화면」 — **한 목록에서** 나온다 (2026-12 점검 「메뉴 목록」).
//
// 예전에는 열린 화면 목록(NINE)과 메뉴(MENU)가 따로 있었다. 한쪽만 고치면
// 「메뉴에 있는데 막음 화면이 뜨는」 자리가 생겼다. 이제는 메뉴(탭 포함)와
// 계정 메뉴의 화면(`ACCOUNT_SCREENS`)이 곧 열린 화면이다. `isNine()` 이 둘에서 판정한다.
//
// 메뉴 판정(`menuOn`)은 「그 주소이거나 그 아래 주소」다 — 상세(`/v3/tasks/12` ·
// `/v3/room/3` · `/v3/docs/7`)는 목록 주소 아래에 있으므로 따로 적지 않는다.
import { V3_BASE } from "./routes";

/** `count` — 탭 옆에 숫자를 붙일 자리(받은 요청 중 대기). Frame 이 읽는다 */
export interface MenuTab { label: string; href: string; match: string[]; lead?: boolean; count?: "requests" }
export interface MenuItem { label: string; href: string; match: string[]; lead?: boolean; tabs?: MenuTab[] }

const p = (s: string) => `${V3_BASE}/${s}`;
const tab = (label: string, path: string, extra: Partial<MenuTab> = {}): MenuTab =>
  ({ label, href: p(path), match: [p(path.split("/")[0])], ...extra });

/**
 * 상단 메뉴 여섯 — 홈 · 업무 · 회의 · 보고 · 문서 · 고객.
 * 2026-12 점검: 「더보기」를 없애고 업무일지 · 내 월간 보고를 「보고」 탭으로 합쳤다(7 → 6).
 * 탭 이름이 곧 화면 이름이다 — 화면 제목 · 권한 안내 · 앱 설치 설명이 이 낱말을 쓴다.
 */
export const MENU: MenuItem[] = [
  // 홈 — 일정(달력) · 팀 소개(2026-12-16)
  {
    label: "홈", href: p("calendar"), match: [],
    tabs: [
      tab("일정", "calendar"),
      tab("팀 소개", "about"),
    ],
  },
  {
    label: "업무", href: p("my"), match: [],
    tabs: [
      tab("내 업무", "my"),
      tab("업무 요청", "requests", { count: "requests" }),
      tab("전체 업무", "tasks"),
      tab("팀원별 현황", "control"),
      tab("성과 카드", "people/me", { match: [p("people")] }),
      tab("정리 필요", "tidy", { lead: true }),
    ],
  },
  { label: "회의", href: p("room"), match: [p("room")] },
  {
    label: "보고", href: p("log"), match: [],
    tabs: [
      tab("업무일지", "log"),
      tab("내 월간 보고", "report"),
      tab("팀 보고", "reports"),
      tab("목표", "goals"),
      tab("성과 분석", "stats", { lead: true }),
    ],
  },
  // 문서 — 노션처럼 쓰는 페이지 · 데이터베이스 표(2026-12-15)
  { label: "문서", href: p("docs"), match: [p("docs")] },
  // 고객 — 요약 · ①유입 · ②수업 · ③콘텐츠 · ④비용·매출 · 회원 · 고객상담 (2026-12-16 분석 순서 확정)
  {
    label: "고객", href: p("pulse"), match: [],
    tabs: [
      tab("요약", "pulse"),
      tab("유입", "an/in", { match: [p("an/in")] }),
      tab("수업", "an/run", { match: [p("an/run")] }),
      tab("콘텐츠", "an/content", { match: [p("an/content")] }),
      // 비용 · 매출 첫 화면은 분석 구간 ④, 자세한 비용(insights) · 가격 분석(unit)은 거기서 들어간다
      tab("비용 · 매출", "an/money", { match: [p("an/money"), p("insights"), p("unit")] }),
      tab("회원", "platform"),
      tab("고객상담", "consult"),
    ],
  },
];
// 탭이 있는 메뉴는 켜짐 판정을 탭에서 모은다 — 두 번 적지 않는다
for (const m of MENU) if (m.tabs) m.match = m.tabs.flatMap((t) => t.match);

/**
 * 계정 메뉴의 화면 — 메뉴 줄에는 없지만 열려 있다.
 * `who` 는 계정 메뉴에 보이는 조건이다. 화면도 **같은 조건**으로 막는다(설정 · 구성원 page.tsx).
 */
export interface AccountScreen { label: string; href: string; who?: "lead" | "admin" }
export const ACCOUNT_SCREENS: AccountScreen[] = [
  { label: "내 정보", href: p("me") },
  { label: "구성원 관리", href: p("members"), who: "admin" },
  { label: "설정", href: p("settings"), who: "lead" },
];

/** 주소가 이 메뉴(또는 탭)에 드는가 */
export const menuOn = (path: string, match: string[]) => match.some((m) => path === m || path.startsWith(`${m}/`));

/**
 * 막음 화면 자신은 메뉴에 없지만 열려 있어야 한다. 안 그러면 막힌 사람을
 * 막음 화면으로 보내고 그 화면이 또 막혀서 고리가 된다.
 */
export const NOT_YET_PATH = `${V3_BASE}/not-yet`;

/** 열린 화면 전부의 주소 앞부분 — 메뉴 · 탭 · 계정 메뉴에서 뽑는다 */
export const OPEN_PATHS: string[] = Array.from(new Set([
  ...MENU.flatMap((m) => [...m.match, ...(m.tabs ?? []).flatMap((t) => t.match)]),
  ...ACCOUNT_SCREENS.map((s) => s.href),
  NOT_YET_PATH,
]));

/** 이 주소가 열린 화면에 드는가. **뿌리(`app/v3/layout.tsx`)가 이걸로 막는다.** */
export function isNine(pathname: string): boolean {
  const path = pathname.split("?")[0].replace(/\/+$/, "") || V3_BASE;
  if (path === V3_BASE) return true;   // `/v3` — 홈으로 넘긴다(app/v3/page.tsx)
  return menuOn(path, OPEN_PATHS);
}

/** 사내포털 — 머리 오른쪽 「사내포털 바로가기」(2026-12, 새 탭으로 연다) */
export const PORTAL_URL = "https://company-robodyne-portal.vercel.app/#home";
