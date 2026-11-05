import { Schema } from 'effect';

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
  source: 'MANUAL' | 'HEALTH';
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
export function weightsToWrite(
  readings: readonly WeightReading[],
  stored: readonly StoredWeight[],
  deleted: readonly Date[],
): { readonly writes: WeightReading[]; readonly skipped: number } {
  const byInstant = new Map(stored.map((entry) => [entry.measuredAt.getTime(), entry]));
  const gone = new Set(deleted.map((instant) => instant.getTime()));

  let skipped = 0;
  const writes = new Map<number, WeightReading>();
  for (const reading of readings) {
    const instant = reading.measuredAt.getTime();
    const entry = byInstant.get(instant);
    if (entry?.source === 'MANUAL' || gone.has(instant)) {
      skipped += 1;
    } else if (entry ? entry.kg !== reading.kg : !writes.has(instant)) {
      writes.set(instant, reading);
    }
  }
  return { writes: [...writes.values()], skipped };
}
