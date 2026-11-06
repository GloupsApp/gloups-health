import { defineConfig } from "astro/config";

export default defineConfig({
  // Serves /privacy as written, without a redirect to /privacy/.
  build: { format: "file" },
  site: "https://gloups.app",
});
