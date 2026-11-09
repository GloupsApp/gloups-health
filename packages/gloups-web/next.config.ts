import path from "node:path";

import type { NextConfig } from "next";

const config: NextConfig = {
  // The repository's own AGENTS.md is the one agents follow.
  agentRules: false,
  headers: () =>
    Promise.resolve([
      {
        headers: [
          // Sign-in and consent must never be framed by another site.
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Content-Type-Options", value: "nosniff" },
        ],
        source: "/:path*",
      },
    ]),
  // One self-contained server to ship in the release image.
  output: "standalone",
  // The workspace packages it imports sit above this one.
  outputFileTracingRoot: path.join(import.meta.dirname, "../.."),
  poweredByHeader: false,
  reactStrictMode: true,
  transpilePackages: ["@gloups/ui"],
};

export default config;
