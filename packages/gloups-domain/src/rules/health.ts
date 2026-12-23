import * as Arr from 'effect/Array';

import type { WeighIn } from './body.ts';

export type WeightReading = Pick<WeighIn, 'at' | 'kg'>;

export interface WeightPlan {
  readonly writes: WeightReading[];
  readonly skipped: number;
}

/**
 * What a sync may change. A reading the person typed or put right is their word,
 * and one they deleted stays deleted: the store on the phone never overrules them.
 */
export function weightsToWrite(input: {
  readonly readings: readonly WeightReading[];
  readonly stored: readonly WeighIn[];
  /** The instants of the readings the person deleted. */
  readonly deleted: readonly number[];
}): WeightPlan {
  const byInstant = new Map(Arr.map(input.stored, (entry) => [entry.at, entry] as const));
  const gone = new Set(input.deleted);

  let skipped = 0;
  const writes = new Map<number, WeightReading>();
  for (const reading of input.readings) {
    const entry = byInstant.get(reading.at);
    if (entry?.source === 'manual' || gone.has(reading.at)) {
      skipped += 1;
    } else if (entry === undefined ? !writes.has(reading.at) : entry.kg !== reading.kg) {
      writes.set(reading.at, reading);
    }
  }
  return { writes: [...writes.values()], skipped };
}
