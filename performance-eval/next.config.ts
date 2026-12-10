import type { NextConfig } from "next";

const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "same-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

const nextConfig: NextConfig = {
  experimental: { authInterrupts: true },
  serverExternalPackages: ["pdfkit", "exceljs"],
  // خطوط PDF تُقرأ من node_modules وقت التشغيل
  outputFileTracingIncludes: { "/api/**": ["./node_modules/@fontsource/ibm-plex-sans-arabic/files/*-{arabic,latin}-{400,700}-normal.woff"] },
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
