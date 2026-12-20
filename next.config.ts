import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // PDF 텍스트 추출 라이브러리는 서버 런타임에서 그대로 require한다(번들링 제외).
  serverExternalPackages: ["unpdf"],
  poweredByHeader: false,
  reactStrictMode: true,
};

export default nextConfig;
