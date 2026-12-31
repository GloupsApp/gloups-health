import { DevToolsVite } from "@effect/ui-devtools/node";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig, loadEnv } from "vite";

export default defineConfig(({ mode }) => ({
  plugins: [tailwindcss(), DevToolsVite.plugin({ dispatch: true })],
  server: {
    host: "127.0.0.1",
    port: 3001,
    // `alchemy dev` answers these through src/worker.ts first. Vite alone
    // forwards them itself.
    proxy: {
      "/api":
        loadEnv(mode, import.meta.dirname)["VITE_GLOUPS_API_URL"] ||
        "http://127.0.0.1:3000",
    },
    strictPort: true,
  },
}));
