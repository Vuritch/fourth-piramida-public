import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER } from "next/constants";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  images: { maximumDiskCacheSize: 512 * 1024 * 1024 },
  async headers() {
    return [{ source: "/:path*", headers: [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "X-Frame-Options", value: "DENY" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
      ...(process.env.NODE_ENV === "production" ? [{ key: "Strict-Transport-Security", value: "max-age=31536000" }] : []),
    ] }, {
      source: "/media/hero/video/:filename(egypt-(?:desktop|mobile)-[0-9a-f]{12}\\.mp4)",
      headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
    }, {
      source: "/media/hero/:filename(giza-pyramids-(?:960-[0-9a-f]{12}\\.webp|portrait-[0-9a-f]{12}\\.avif))",
      headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
    }, {
      source: "/media/auth/:filename((?:giza|luxor)-(?:1080|1620)-[0-9a-f]{12}\\.(?:avif|webp))",
      headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
    }, {
      source: "/media/dashboard/:filename(giza-(?:wide|portrait)-[0-9]+-[0-9a-f]{12}\\.(?:avif|webp))",
      headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
    }];
  },
};

export default function config(phase: string): NextConfig {
  // Release builds must not replace a running developer server's assets/cache.
  return { ...nextConfig, distDir: process.env["NEXT_DIST_DIR"] ?? (phase === PHASE_DEVELOPMENT_SERVER ? ".next-development" : ".next") };
}
