import { defineConfig } from 'vitest/config';

/** What only a real host shows (`*.workerd.ts`), on a local workerd. */
export default defineConfig({
  test: {
    include: ['test/**/*.workerd.ts'],
    // Files side by side would share one local runtime.
    fileParallelism: false,
    sequence: { shuffle: true },
    testTimeout: 90_000,
  },
});
