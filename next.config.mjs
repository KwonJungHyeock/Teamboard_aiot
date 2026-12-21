/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  experimental: {
    // 자동 마이그레이션(파트 X) — lib/core/db 가 최초 DB 접근 시 db/migrations/*.sql 를 fs로 읽어
    // 적용한다. import가 아니라 런타임 fs 로 읽히므로 모든 서버 함수 번들에 포함시킨다
    // (lib/core/db 는 사실상 모든 서버 라우트/서버 컴포넌트가 사용).
    outputFileTracingIncludes: {
      "/**": ["./db/migrations/**"],
    },
  },
};

export default nextConfig;
