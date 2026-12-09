import { defineConfig } from "astro/config";

export default defineConfig({
  // Serves /privacy as written, without a redirect to /privacy/.
  build: { format: "file" },
  // Explicit static output so Alchemy deploys as an assets-only Cloudflare Worker.
  output: "static",
  site: "https://gloups.app",
});
