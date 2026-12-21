// 페이지 접근 가드 — 세션 쿠키 없으면 /login으로. (서명 검증은 서버 컴포넌트/API에서 수행)
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { HOME_PATH, V3_BASE, V3_MOVED, safeNext, v3Destination } from "./lib/nav/routes";
import { notYetForOld, notYetHref } from "./lib/nav/not-yet";

const SESSION_COOKIE = "tb_session";
/** 미들웨어가 실어 주는 지금 경로. `app/v3/layout.tsx` 가 읽는다. */
export const PATH_HEADER = "x-tb-path";

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (
    pathname.startsWith("/login") ||
    pathname.startsWith("/api") ||
    pathname.startsWith("/.well-known") || // MCP 클라이언트의 OAuth 찾기 — 로그인 화면 대신 JSON 404
    pathname.startsWith("/_next") ||
    pathname.startsWith("/brand") || // 브랜드 로고 등 공개 자산(로그인 전 표시)
    pathname === "/favicon.ico" ||
    // 앱 설치 · 알림(2026-10 알림 A) — 브라우저가 로그인 쿠키 없이도 읽어야 한다
    pathname === "/sw.js" || pathname === "/manifest.webmanifest"
  ) {
    return NextResponse.next();
  }
  /*
   * 쿠키가 없거나 **이미 만료된** 쿠키면 로그인으로 — 보던 주소를 `next` 로 싣는다.
   * 만료는 본문의 `exp` 만 읽어서 본다(서명은 서버가 본다). 여기서 하는 일은 **막는 쪽**뿐이라
   * 서명을 안 봐도 안전하다 — 만료로 읽히면 로그인 화면으로 보낼 뿐 아무것도 열지 않는다.
   */
  const token = request.cookies.get(SESSION_COOKIE)?.value;
  const expired = token ? tokenExpired(token) : false;
  if (!token || expired) {
    const url = new URL("/login", request.url);
    const next = safeNext(pathname + request.nextUrl.search);
    if (next && next !== "/") url.searchParams.set("next", next);
    if (expired) url.searchParams.set("reason", "expired");
    const res = NextResponse.redirect(url);
    if (expired) res.cookies.set(SESSION_COOKIE, "", { path: "/", maxAge: 0 });
    return res;
  }
  // 없어진 v3 주소(옛 「새 업무」 · 「팀」) — 지금 화면으로
  const moved = V3_MOVED[pathname.replace(/\/+$/, "")];
  if (moved) {
    // 옮긴 곳에 제 쿼리가 없으면 원래 쿼리를 붙여 준다(옛 /v3/pulse?k=soon → /v3/flow?k=soon)
    const to = new URL(moved, request.url);
    if (!to.search && request.nextUrl.search) to.search = request.nextUrl.search;
    return NextResponse.redirect(to);
  }
  /*
   * ── 2026-10 옛 화면 철거 — 옛 주소는 **여기서** 새 화면으로 보낸다 ──────
   *
   * 옛 셸(`AppShell`)이 하던 일이다. 셸과 옛 화면을 지웠으니 같은 표(`ROUTE_PAIRS` ·
   * `NOT_YET`)를 여기서 읽는다 — 둘 다 DB 를 안 읽는 순수한 표라 미들웨어에서 된다.
   *   · 막힌 것(아직 새 화면이 없는 것)이 먼저 → 막음 화면
   *   · 짝이 있으면 → 그 새 화면(이유 `?denied=` 는 따라간다)
   *   · 나머지 옛 주소 → 첫 화면(홈). 404 보다 낫다 — 북마크가 옛 주소다.
   */
  if (!pathname.startsWith(V3_BASE)) {
    const full = pathname + request.nextUrl.search;
    const blocked = notYetForOld(pathname);
    const to = blocked ? notYetHref(blocked.key) : (v3Destination(full) ?? HOME_PATH);
    // 개발 서버는 요청 주소의 호스트를 localhost 로 바꿔 놓는다 — 로컬 검사는 `BASE=http://localhost:3000` 으로 돈다.
    return NextResponse.redirect(new URL(to, request.url));
  }
  /*
   * 지금 경로를 **서버 컴포넌트가 읽을 수 있게** 넘긴다 (MD-P-2026-043 §C).
   * 새 화면 뿌리(`app/v3/layout.tsx`)가 열한 화면 밖의 주소를 막음 화면으로 보낼 때 쓴다.
   * **쿼리까지** 넘긴다.
   */
  const h = new Headers(request.headers);
  h.set(PATH_HEADER, pathname + request.nextUrl.search);
  return NextResponse.next({ request: { headers: h } });
}

/** 토큰 본문의 `exp` 가 지났는가. 읽을 수 없으면 `false` — 판정은 서버(서명 검증)에 맡긴다 */
function tokenExpired(token: string): boolean {
  try {
    const body = token.slice(0, token.lastIndexOf("."));
    const json = atob(body.replace(/-/g, "+").replace(/_/g, "/"));
    const exp = JSON.parse(json).exp;
    return typeof exp === "number" && exp < Math.floor(Date.now() / 1000);
  } catch {
    return false;
  }
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
