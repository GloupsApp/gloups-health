import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    // They take minutes: `vitest.verify.config.ts` runs them.
    exclude: ['test/**/*.{prove,verify}.test.ts'],
    sequence: { shuffle: true },
    testTimeout: 60_000,
  },
});
