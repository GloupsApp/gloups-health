import { defineConfig } from 'vitest/config';

/** The proofs (`*.prove.test.ts`) and the search (`*.verify.test.ts`), which take minutes. */
export default defineConfig({
  test: {
    include: ['test/**/*.{prove,verify}.test.ts'],
    testTimeout: 1_500_000,
  },
});
