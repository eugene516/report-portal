import type { NextConfig } from "next";

// 광고주별 데이터는 요청마다 새로 읽어야 하므로(캐시 금지) Cache Components 를 쓰지 않고
// 각 페이지에서 dynamic = "force-dynamic" 으로 고정한다.
const nextConfig: NextConfig = {
  poweredByHeader: false,
  experimental: {
    // 마우스를 올리거나 터치할 때 미리 받은 화면(IntentPrefetch)은 30초까지만 쓴다 (기본 5분 → 오래된 숫자가 보이지 않게).
    // dynamic 은 기본값 0 그대로: 평소 화면 이동은 매번 새로 불러온다.
    staleTimes: { static: 30 },
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        ],
      },
      {
        // 광고주 링크의 토큰이 외부 사이트로 새지 않도록
        source: "/r/:path*",
        headers: [
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
        ],
      },
    ];
  },
};

export default nextConfig;
