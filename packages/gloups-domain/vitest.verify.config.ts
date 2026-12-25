import * as Arr from 'effect/Array';
import * as Rec from 'effect/Record';
import { defineConfig } from 'vitest/config';

import { dayProofs } from './test/Day.proofs.ts';

declare module 'vitest' {
  interface ProvidedContext {
    /** The name of one of `dayProofs`. */
    proof: string;
  }
}

const ofTheDay = 'test/Day.prove.test.ts';

/** The proofs (`*.prove.test.ts`) and the search (`*.verify.test.ts`), which take minutes. */
export default defineConfig({
  test: {
    testTimeout: 600_000,
    // The prover loads each file itself, and knows a function it is told not to read when it
    // is the very one it loaded. Vite's own loader gives the tests another copy.
    experimental: { viteModuleRunner: false },
    projects: [
      {
        extends: true,
        test: { name: 'domain', include: ['test/**/*.{prove,verify}.test.ts'], exclude: [ofTheDay] },
      },
      // Each in a process of its own, as many at once as there are workers: in one process
      // for all of them the solver slows down, then gives up on what it proves alone.
      ...Arr.map(Rec.keys(dayProofs), (proof) => ({
        extends: true as const,
        test: { name: proof, include: [ofTheDay], provide: { proof } },
      })),
    ],
  },
});
