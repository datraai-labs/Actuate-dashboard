import type { NextConfig } from "next";

// Hosts allowed to request dev-only assets. Next blocks cross-origin requests to
// /_next/* in development, so behind a proxy (JarvisLabs, ngrok, Codespaces) the
// client bundle 403s, React never hydrates, and every button and dropzone on the
// page is inert. Comma-separated.
// Note `**` and not `*`: a single `*` matches exactly one label, and JarvisLabs hosts
// are two deep (<id>.notebooksn.jarvislabs.net).
const devOrigins = (process.env.NEXT_PUBLIC_DEV_ORIGINS ?? "**.jarvislabs.net")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

// Same-origin proxy to the API. JarvisLabs gives every exposed port its own HTTPS
// domain, so pointing the browser straight at the API would mean a second hostname,
// mixed content (HTTPS page -> HTTP API) and CORS. Proxying server-side avoids all
// three: the browser only ever talks to the web origin.
const apiTarget = process.env.API_PROXY_TARGET ?? "http://127.0.0.1:8000";

const nextConfig: NextConfig = {
  allowedDevOrigins: devOrigins,
  async rewrites() {
    return [
      { source: "/api/:path*", destination: `${apiTarget}/:path*` },
      { source: "/storage/:path*", destination: `${apiTarget}/storage/:path*` },
    ];
  },
};

export default nextConfig;
