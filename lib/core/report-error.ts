// 오류 화면이 부른다 — 무슨 오류가 어디서 났는지 서버에 한 번 알린다(로그인 안 했으면 서버가 버린다).
//   운영 빌드에서 서버 쪽 오류는 글이 가려지고 번호(digest)만 온다 — 번호로 Vercel 로그와 맞춰 본다.
export function reportError(error: Error & { digest?: string }) {
  try {
    void fetch("/api/client-error", {
      method: "POST", keepalive: true, headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ path: location.pathname, message: `${error.name}: ${error.message}`.slice(0, 500), digest: error.digest ?? "" }),
    }).catch(() => {});
  } catch { /* 알리기는 덤이다 */ }
}
