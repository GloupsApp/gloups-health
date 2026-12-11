import { Array as Arr, Schema } from 'effect';
import { dual } from 'effect/Function';

export const WeightEntryId = Schema.String.pipe(Schema.brand('WeightEntryId'));
export type WeightEntryId = typeof WeightEntryId.Type;

export interface DailyActivity {
  date: string;
  activeKcal: number;
  steps: number;
}

export interface WeightReading {
  measuredAt: Date;
  kg: number;
}

export interface WeighIn {
  id: string;
  measuredAt: Date;
  kg: number;
  source: 'manual' | 'health';
}

export interface SyncSummary {
  daysWritten: number;
  weightsWritten: number;
  weightsSkipped: number;
}

export interface StoredWeight {
  readonly measuredAt: Date;
  readonly kg: number;
  readonly source: WeighIn['source'];
}

/**
 * What a sync may change. A reading the person typed or put right is their word,
 * and one they deleted stays deleted: the store on the phone never overrules them.
 */
type WeightPlan = { readonly writes: WeightReading[]; readonly skipped: number };

export const weightsToWrite: {
  (stored: readonly StoredWeight[], deleted: readonly Date[]): (readings: readonly WeightReading[]) => WeightPlan;
  (readings: readonly WeightReading[], stored: readonly StoredWeight[], deleted: readonly Date[]): WeightPlan;
} = dual(3, (readings: readonly WeightReading[], stored: readonly StoredWeight[], deleted: readonly Date[]) => {
  const byInstant = new Map(Arr.map(stored, (entry) => [entry.measuredAt.getTime(), entry] as const));
  const gone = new Set(Arr.map(deleted, (instant) => instant.getTime()));

  let skipped = 0;
  const writes = new Map<number, WeightReading>();
  for (const reading of readings) {
    const instant = reading.measuredAt.getTime();
    const entry = byInstant.get(instant);
    if (entry?.source === 'manual' || gone.has(instant)) {
      skipped += 1;
    } else if (entry === undefined ? !writes.has(instant) : entry.kg !== reading.kg) {
      writes.set(instant, reading);
    }
  }
  return { writes: [...writes.values()], skipped };
});
