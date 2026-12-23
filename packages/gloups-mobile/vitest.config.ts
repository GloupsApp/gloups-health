import { NativeVitest } from "@effect/ui-native/node";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [NativeVitest.plugin()],
  test: {
    include: ["test/**/*.test.ts"],
    sequence: { shuffle: true },
    setupFiles: ["test/fixtures/hermes.ts"],
    testTimeout: 60_000,
  },
});
