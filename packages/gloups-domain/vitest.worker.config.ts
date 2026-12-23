import { defineConfig } from 'vitest/config';

/** What only a real host shows (`*.workerd.ts`), on a local workerd. */
export default defineConfig({
  test: { include: ['test/**/*.workerd.ts'], testTimeout: 90_000 },
});
