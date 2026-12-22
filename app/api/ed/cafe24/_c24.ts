// 카페24 주소 도우미 — Redirect URI · 지금 계정(역할이 바뀐 사람은 바로 막히게 DB 에서 다시 읽는다)
import { AuthError, getLiveSession } from "@/lib/core/auth";

/** 개발자센터에 등록한 값과 글자까지 같아야 한다. CAFE24_REDIRECT_URI 가 있으면 그것, 없으면 이 서버 주소 */
export const redirectUri = (request: Request) =>
  process.env.CAFE24_REDIRECT_URI?.trim() || new URL("/api/ed/cafe24/callback", new URL(request.url).origin).toString();

export async function me() {
  const live = await getLiveSession();
  if (!live) throw new AuthError(401, "로그인이 필요합니다.");
  return live.user;
}

/** 원본 › 구매로 돌아가며 결과 코드만 싣는다(문구는 화면의 고정 표에서) */
export const back = (request: Request, code: string) => {
  const u = new URL("/v3/platform?tab=buy", new URL(request.url).origin);
  u.searchParams.set("cafe24", code);
  return u;
};
