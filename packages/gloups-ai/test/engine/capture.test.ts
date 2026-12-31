import { describe, expect, it } from 'bun:test';
import { Array as Arr, Context, Effect, Tracer } from 'effect';

import { capturedEngine } from '../../src/engine/capture.ts';
import { Models } from '../../src/engine/models.ts';
import { engine, HAIKU, scoped } from './engine.ts';

describe('capturedEngine', () => {
  it('keeps what a call is made through, and not the span it was built in', () =>
    Effect.gen(function* () {
      const { layer } = yield* engine([]);
      const kept = yield* capturedEngine.pipe(Effect.withSpan('building'), Effect.provide(layer));
      expect(Context.get(kept, Models).words).toBe(HAIKU);
      expect(Arr.fromIterable(kept.mapUnsafe.keys())).not.toContain(Tracer.ParentSpan.key);
      expect(kept.mapUnsafe.size).toBe(2);
    }).pipe(scoped));
});
