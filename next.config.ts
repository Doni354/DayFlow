import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  distDir: process.env.NEXT_DIST_DIR || ".next",
  serverExternalPackages: ["firebase-admin"],
  eslint: {
    ignoreDuringBuilds: process.env.SKIP_BUILD_LINT === "1",
  },
  typescript: {
    ignoreBuildErrors: process.env.SKIP_BUILD_TYPECHECK === "1",
  },
};

export default nextConfig;
