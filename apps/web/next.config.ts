import type { NextConfig } from "next";
import path from "node:path";

// Allow the development bundle to hydrate behind an HTTPS notebook/proxy host.
const devOrigins = (process.env.NEXT_PUBLIC_DEV_ORIGINS ?? "**.jarvislabs.net")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

// Keep browser traffic same-origin when the web and API ports have different proxy hosts.
const apiTarget = process.env.API_PROXY_TARGET ?? "http://127.0.0.1:8000";

const nextConfig: NextConfig = {
  allowedDevOrigins: devOrigins,
  async rewrites() {
    return [
      { source: "/api/:path*", destination: `${apiTarget}/:path*` },
      { source: "/storage/:path*", destination: `${apiTarget}/storage/:path*` },
    ];
  },
  // Keep Turbopack anchored to this app. A lockfile above the repository otherwise makes
  // Next infer the wrong workspace root and depth-2 routes resolve as 404s in development.
  turbopack: {
    // Dependencies are hoisted to the dashboard workspace root in this npm monorepo.
    root: path.resolve(__dirname, "../.."),
  },
};

export default nextConfig;
