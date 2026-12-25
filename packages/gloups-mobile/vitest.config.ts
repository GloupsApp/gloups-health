import { NativeVitest } from "@effect/ui-native/node";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [NativeVitest.plugin()],
  test: {
    // The phone of the tests is in France, wherever they run.
    env: { TZ: "Europe/Paris" },
    include: ["test/**/*.test.ts"],
    sequence: { shuffle: true },
    setupFiles: ["test/fixtures/hermes.ts"],
    testTimeout: 60_000,
  },
});
