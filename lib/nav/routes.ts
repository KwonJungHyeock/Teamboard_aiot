// v3 경로 — **순수한 값만.** DB 를 안 건드린다 (MD-P-2026-042 §B).
//
// 미들웨어(엣지) · 클라이언트 부품(Frame · 로그인 화면)이 함께 읽는다 — 그래서 `pg` 같은
// 서버 모듈을 이 파일에 끌어오면 안 된다(브라우저 번들이 「모듈을 찾을 수 없다」로 죽는다).

/** 새 화면이 사는 곳. 경로를 문자열로 흩뿌리지 않는다. */
export const V3_BASE = "/v3";

/**
 * 같은 자리를 가리키는 **옛 경로 ↔ v3 경로** 짝.
 *
 * 이 표가 있어야 하는 이유: 스위치를 켜면 「모든 내부 링크가 새 경로로」 가야
 * 하는데, 옛 화면 수십 곳의 `href` 를 고치는 것은 **기존 화면을 고치지 않는다**는
 * 이번 회차의 첫째 원칙을 정면으로 어긴다. 대신 옛 경로가 v3 로 **보내 준다**.
 * 고칠 자리가 하나면 스위치를 껐을 때 되돌아오는 것도 확실하다.
 *
 * 화면이 아직 없는 항목은 여기 넣지 않는다 — 넣는 순간 갈 곳 없는 이동이 된다.
 * §C 에서 화면 하나를 지을 때마다 한 줄씩 는다.
 */
export interface RoutePair {
  /** 옛 경로. 정확히 이 경로일 때만 보낸다(하위 경로는 각자 등록). */
  old: string;
  /** v3 경로. `V3_BASE` 로 시작한다. */
  v3: string;
  /** 무슨 화면인지 — 검사기와 사람이 읽는다. */
  what: string;
}

export const ROUTE_PAIRS: RoutePair[] = [
  // 화면이 생길 때마다 한 줄씩 는다. **짝이 되는 옛 경로가 실재하는지**
  // 검사기가 확인한다 — 없는 경로를 적으면 아무도 안 지나가는 규칙이 된다.
  /*
   * 2026-10 관제 패널 — **첫 화면은 관제다**(지시: 「첫 화면 바로 적용」). 로그인하면
   * `/` 로 오고, 여기서 관제로 보낸다. 「대시보드」(`/v3`)는 그대로 있고 레일에서 간다.
   */
  // 2026-10 팀 피드백 2차 — 첫 화면(홈)은 일정이다
  { old: "/", v3: `${V3_BASE}/calendar`, what: "홈 — 일정 + 내 업무 요약 (첫 화면)" },
  { old: "/tasks", v3: `${V3_BASE}/tasks`, what: "업무 (옛 업무 목록)" },
  { old: "/calendar", v3: `${V3_BASE}/calendar`, what: "캘린더 (옛 캘린더)" },
  /*
   * 067 §D-23 — `/profile` 은 **막음이 아니라 「내 정보」로** 간다.
   * 066 에서는 화면이 없어서 막음 화면으로 보냈다. 화면이 섰으므로 그 줄을
   * `lib/nav/not-yet.ts` 에서 지우고 여기 한 줄을 더했다 — 「푸는 일은 한 줄
   * 지우기」가 그런 뜻이다(§B-10).
   * `/settings` 는 2026-10 설정 화면이 서서 아래 줄로 새 화면에 간다.
   */
  { old: "/profile", v3: `${V3_BASE}/me`, what: "내 정보 (옛 프로필)" },
  /*
   * 067 §B · §C — 목표와 구성원 화면이 섰다. 이 표의 규칙대로(「화면이 생길
   * 때마다 한 줄씩 는다」) 옛 주소를 새 화면으로 보낸다. 안 보내면 스위치가
   * 켜진 채 `/goals` 를 치면 **옛 화면이 열린다** — 전량 실행 전에 경로를 데우다
   * 그걸 봤다.
   */
  { old: "/goals", v3: `${V3_BASE}/goals`, what: "목표 (옛 목표 나무)" },
  { old: "/members", v3: `${V3_BASE}/members`, what: "구성원 (옛 구성원 관리)" },
  // 2026-10 회의실(0038) — 옛 허들룸 자리를 회의실이 잇는다. 막음 표(`not-yet.ts`)의 허들 줄은 지웠다.
  { old: "/huddle", v3: `${V3_BASE}/room`, what: "회의실 (옛 허들룸)" },
  // 2026-10 설정 — 막음 표의 설정 줄을 지우고 새 화면으로 잇는다
  { old: "/settings", v3: `${V3_BASE}/settings`, what: "설정 (옛 설정)" },
  // 2026-12 점검 — 옛 보고 북마크가 「아직 열지 않음」으로 갔다. 팀 보고 화면이 이미 있다
  { old: "/reports", v3: `${V3_BASE}/reports`, what: "팀 실적 보고 (옛 보고)" },
  // 「새 업무」에는 짝이 되는 **옛 경로가 없다** — 옛 화면에서 등록은 모달이라
  // 주소가 없다. 짝표에 안 적는다: 없는 경로를 적으면 아무도 안 지나가는 규칙이 된다.
];

/** 첫 화면 — 로그인 뒤 · 모르는 옛 주소 · 알림 기본값이 모두 여기로 간다 */
export const HOME_PATH = `${V3_BASE}/calendar`;

/**
 * 없어진 v3 주소 → 지금 화면 (middleware 가 보낸다). 폴더를 지웠으므로 여기서 잇는다.
 */
export const V3_MOVED: Record<string, string> = {
  [`${V3_BASE}/new`]: `${V3_BASE}/my`,      // 옛 「새 업무」 — 한 줄 등록창과 상세 드로어로 합쳤다
  [`${V3_BASE}/team`]: `${V3_BASE}/control`, // 옛 「팀」 — 팀원별 현황으로 합쳤다
  [`${V3_BASE}/stats`]: `${V3_BASE}/people/team`, // 옛 「성과 분석」 — 성과 카드의 「팀 전체」로 합쳤다(2026-12-17)
  [`${V3_BASE}/tidy`]: `${V3_BASE}/tasks?fix=1`, // 옛 「정리 필요」 — 전체 업무 안으로 합쳤다(2026-12-17)
  [`${V3_BASE}/unit`]: `${V3_BASE}/flow?s=money#price`, // 옛 「가격 분석」 — 비용 · 매출 구간 아래로 합쳤다(2026-12-17)
  // 옛 「핵심 지표」 · 「분석」 — 흐름 한 화면으로 합쳤다(2026-12-21). ?k= 는 middleware 가 그대로 붙여 준다
  [`${V3_BASE}/pulse`]: `${V3_BASE}/flow`,
  [`${V3_BASE}/an`]: `${V3_BASE}/flow`,
  [`${V3_BASE}/an/in`]: `${V3_BASE}/flow?s=in`,
  [`${V3_BASE}/an/run`]: `${V3_BASE}/flow?s=run`,
  [`${V3_BASE}/an/content`]: `${V3_BASE}/flow?s=content`,
  [`${V3_BASE}/an/money`]: `${V3_BASE}/flow?s=money`,
};

/**
 * 업무 하나로 가는 곳. **한 곳에서 정한다.**
 *
 * C-1 을 낼 때 이 함수는 옛 상세 패널(`/tasks?panel=task:{id}`)을 가리켰다.
 * v3 에 상세가 없었기 때문이다 — 보이면 눌리고, 눌렀는데 없으면 그건 없는
 * 화면이 아니라 고장이다(§G).
 *
 * **C-4 가 섰으므로 이 한 줄이 바뀐다.** 오늘·업무·새 업무·캘린더가 전부
 * 이 함수를 부르므로, 네 화면의 목적지가 한꺼번에 새 상세로 옮겨 간다.
 */
export function taskHref(id: number): string {
  return `${V3_BASE}/tasks?task=${id}`;
}

/**
 * 옛 주소가 v3 에서 어디로 가는가. 짝이 없으면 `null` — **보내지 않는다.**
 *
 * `full` 은 **쿼리까지 붙은 주소**다(`/tasks?panel=task:12`).
 *
 * ── 없어진 예외 하나 ────────────────────────────────────────────
 *
 * 045 까지는 상세를 여는 주소(`panel` · `task` · `goal`)를 통째로 안 보냈다.
 * v3 에 상세가 없어서, 보내면 `taskHref()` 가 목록으로 삼켜졌기 때문이다.
 * C-4 가 섰으니 그 예외는 지웠다 — 남겨 두면 「왜 이게 여기 있지」가 된다.
 *
 * ── 지우되 **버리지는 않는다** ──────────────────────────────────
 *
 * 예외를 그냥 없애면 `/tasks?panel=task:12` 가 v3 **목록**으로 간다. 주소는
 * 맞는데 도착한 화면은 그 업무가 아니다 — 어느 업무였는지가 조용히 사라지는,
 * §G 가 말한 바로 그 모양이다. 그래서 **번호를 옮겨 준다**: 옛 상세 주소는 새
 * 상세로 간다. 옛 화면이 그 링크를 여러 곳에서 쓰고 있고(가오픈 기한 화면 등),
 * 그 파일들은 이번에도 안 고친다.
 *
 * `goal` 은 옮길 곳이 없다 — v3 에 목표 화면이 없다. `/tasks?panel=goal:…` 은
 * 실재하지 않는 조합이라 목록으로 보내도 잃는 것이 없다.
 */
const TASK_PANEL = /^task:(\d+)$/;

/** 옛 상세 주소에서 업무 번호를 읽는다. 없으면 `null`. */
export function taskIdFromLegacy(search: string): number | null {
  const q = new URLSearchParams(search);
  const panel = q.get("panel");
  const m = panel ? TASK_PANEL.exec(panel) : null;
  if (m) return Number(m[1]);
  // 레거시 파라미터. 옛 패널이 아직 `?task=12` 도 읽는다.
  const legacy = q.get("task");
  if (legacy && /^\d+$/.test(legacy)) return Number(legacy);
  return null;
}

/**
 * 옮겨 갈 때 **함께 가는 것**.
 *
 * 밀려난 이유(`denied`)가 그렇다. 팀원이 `/v3/stats` 에서 막히면 `/?denied=stats`
 * 로 가는데, 스위치가 켜져 있으면 옛 셸이 다시 `/v3` 로 보낸다. 그때 이유를
 * 떨어뜨리면 **아무 설명 없이 새 홈에 서 있게** 된다 — 고치려던 그 자리다.
 */
const CARRY = ["denied"];

function withCarried(to: string, search: string): string {
  const from = new URLSearchParams(search);
  const keep = new URLSearchParams();
  for (const k of CARRY) { const v = from.get(k); if (v !== null) keep.set(k, v); }
  return keep.toString() ? `${to}?${keep}` : to;
}

export function v3Destination(full: string): string | null {
  const [path, search = ""] = full.split("?");
  const pair = ROUTE_PAIRS.find((p) => p.old === path);
  if (!pair) return null;
  if (path === "/tasks") {
    const id = taskIdFromLegacy(search);
    if (id !== null) return withCarried(taskHref(id), search);
  }
  return withCarried(pair.v3, search);
}

/**
 * 로그인 뒤 돌아갈 곳(`?next=`) — **이 사이트 안의 상대 주소만** 받는다.
 * `//남의사이트` · `/\남의사이트` · `http:` 같은 것은 버리고 `null`(첫 화면으로).
 * 로그인 · API 주소로는 돌려보내지 않는다(고리 · 빈 JSON 화면).
 */
export function safeNext(raw: string | null | undefined): string | null {
  if (!raw || raw.length > 600) return null;
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.startsWith("/\\")) return null;
  if (/[\u0000-\u001f\\]/.test(raw)) return null;
  const path = raw.split(/[?#]/)[0];
  if (path === "/login" || path.startsWith("/login/") || path.startsWith("/api/") || path === "/api") return null;
  return raw;
}
