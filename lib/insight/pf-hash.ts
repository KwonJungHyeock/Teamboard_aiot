// 플랫폼 회원 이메일 열쇠 해시 — 원문을 남기지 않고 「같은 이메일인가」만 맞춘다(서버 전용).
//   AUTH_SECRET 으로 만든 HMAC 이라 해시만으로는 되돌리거나 사전 대입으로 찾기 어렵다.
//   다만 회사가 원본과 맞춰 볼 수 있으니 여전히 개인정보(가명)다 — 줄이는 것이지 없애는 것이 아니다.
import { createHmac } from "node:crypto";

export function emailHash(e: string): string {
  const k = process.env.AUTH_SECRET;
  if (!k) throw new Error("AUTH_SECRET 이 없어 이메일 해시를 만들 수 없습니다.");
  const v = e.trim().toLowerCase();
  return v ? createHmac("sha256", k).update(`pf-email:${v}`).digest("hex").slice(0, 32) : "";
}
