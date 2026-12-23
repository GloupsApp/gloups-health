import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // `test/worker` runs with Bun, on a local workerd.
    include: ['test/*.test.ts'],
    sequence: { shuffle: true },
    testTimeout: 60_000,
  },
});
