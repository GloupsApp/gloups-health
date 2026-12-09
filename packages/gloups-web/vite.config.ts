import tailwindcss from "@tailwindcss/vite";
import { plugin as htmlServer } from "effect/ui/html/HtmlServerVite";
import { defineConfig } from "vite";

export default defineConfig({
  build: { outDir: "dist/client" },
  plugins: [
    tailwindcss(),
    htmlServer({
      entry: "/src/entry.server.ts",
      serverOutDir: "dist/server",
    }),
  ],
});
