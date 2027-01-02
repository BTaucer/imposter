import type { NextConfig } from "next"

// Django is served under /api of this same address, so the browser sees one origin: no CORS,
// no cross-site cookies, no API address baked into the page. The default is the
// service name in docker-compose.yml.
const BACKEND_URL = process.env.BACKEND_URL || "http://imposter-backend:8000"

const nextConfig: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  // Django's URLs end with a slash; without this Next redirects them away.
  skipTrailingSlashRedirect: true,
  async rewrites() {
    return [
      // Django admin's static files: must come first, the rule below adds a slash.
      { source: "/api/static/:path*", destination: `${BACKEND_URL}/api/static/:path*` },
      // Also carries the rooms' WebSocket (/api/rooms/current/socket/): Next passes upgrades on.
      { source: "/api/:path*", destination: `${BACKEND_URL}/api/:path*/` },
    ]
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
    ]
  },
}

export default nextConfig
