// 없어진 기능 — **한 파일에 모은다.**
//
// 옛 북마크 · 옛 링크로 들어오는 사람에게 「없어진 기능입니다 · 대신 ○○」를 말하고
// 대신 쓸 화면으로 가는 단추를 준다. 404 로 두면 주소를 잘못 친 줄 알거나
// 고장 난 줄 안다 — 둘 다 사실이 아니다.
//
// 읽개(`notYetOf`)는 **모르는 열쇠면 `null`** 을 낸다. 주소는 사람이 손으로 고칠 수 있고,
// 거기 적힌 글자를 화면에 옮기면 남이 써 준 문장을 우리 목소리로 읽게 된다.
import { V3_BASE } from "./routes";

export interface NotYetScreen {
  key: string;
  /** 사람이 부르던 이름 */
  label: string;
  /** 대신 쓸 화면 — 이름은 메뉴 탭 이름과 같게 */
  instead: { label: string; href: string };
  /** 옛 주소. 주소로 직접 들어와도 이 화면으로 보낸다. `null` 이면 옛 주소가 없다 */
  old: string | null;
  /** `old` 로 **시작하는** 주소까지 (`/projects/7` · `/areas/rnd`) */
  prefix?: boolean;
}

const HOME = { label: "홈", href: `${V3_BASE}/calendar` };
const ALL_TASKS = { label: "전체 업무", href: `${V3_BASE}/tasks` };
const DOCS = { label: "문서", href: `${V3_BASE}/docs` };

/** 없어진 기능과 그 대신. 화면이 다시 서면 줄을 지운다. */
export const NOT_YET: NotYetScreen[] = [
  { key: "projects", label: "프로젝트", old: "/projects", prefix: true, instead: ALL_TASKS },
  { key: "signals", label: "시그널", old: "/signals", instead: { label: "회의", href: `${V3_BASE}/room` } },
  { key: "inbox", label: "승인 인박스", old: "/inbox", instead: { label: "업무 요청", href: `${V3_BASE}/requests` } },
  // 최근 활동은 아래 LIVE 줄을 누르면 옆 창으로 열린다 — `?activity=1` 이 그 창을 연다(Frame)
  { key: "activity", label: "활동", old: "/activity", instead: { label: "최근 활동", href: `${V3_BASE}/calendar?activity=1` } },
  { key: "handover", label: "인수인계", old: "/handover", instead: DOCS },
  { key: "saved", label: "저장한 보기", old: "/saved", instead: ALL_TASKS },
  { key: "notes", label: "메모", old: "/notes", instead: DOCS },
  { key: "status", label: "시스템 상태", old: "/status", instead: HOME },
  { key: "areas", label: "영역", old: "/areas", prefix: true, instead: ALL_TASKS },
  { key: "open-due", label: "가오픈 기한", old: "/open-due", instead: ALL_TASKS },
  { key: "agent-usage", label: "에이전트 사용량", old: "/admin/agent-usage", instead: { label: "내 정보 › Claude 연결", href: `${V3_BASE}/me#claude` } },
];

/** 돌아갈 길 — 로그인한 누구나 볼 수 있는 첫 화면(홈) */
export const NOT_YET_BACK = { label: "홈으로", href: HOME.href };

/** 막는 자리가 부른다. */
export function notYetHref(key: string): string {
  return `${V3_BASE}/not-yet?k=${key}`;
}

/** 도착한 화면이 부른다. **모르는 열쇠면 `null`** — 아무 말도 안 만든다. */
export function notYetOf(key: string | null | undefined): NotYetScreen | null {
  if (!key) return null;
  return NOT_YET.find((s) => s.key === key) ?? null;
}

/** 옛 주소가 없어진 기능인가. 긴 것부터 봐서 `/projects/7` 이 `/projects` 에 걸리게 한다. */
export function notYetForOld(path: string): NotYetScreen | null {
  const clean = path.split("?")[0].replace(/\/+$/, "") || "/";
  return [...NOT_YET]
    .filter((s) => s.old !== null)
    .sort((a, b) => (b.old as string).length - (a.old as string).length)
    .find((s) => (s.prefix ? clean === s.old || clean.startsWith(`${s.old}/`) : clean === s.old))
    ?? null;
}
