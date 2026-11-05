import { beforeEach, describe, expect, it } from 'bun:test';
import { Effect, Layer } from 'effect';
import { UserId } from '../../shared/domain/user-id';
import { WeightNotFound } from '../domain/errors';
import { WeightEntryId, type StoredWeight, type WeighIn, type WeightReading } from '../domain/health';
import { Health } from './health';
import { WeightHistory } from './weight-history';

const user = UserId.make('user-1');
const id = WeightEntryId.make('weight-1');
const at = new Date(Date.UTC(2026, 8, 10, 8));
const entry: WeighIn = { id, measuredAt: at, kg: 80, source: 'manual' };

let stored: StoredWeight[];
let synced: WeightReading[][];
let days: number;
let refreshes: number;
let locks: number;
let exists: boolean;

const memory = Layer.succeed(
  WeightHistory,
  WeightHistory.of({
    saveActivity: (_, saved) =>
      Effect.sync(() => {
        days = saved.length;
      }),
    readingsAt: () => Effect.sync(() => ({ stored, deleted: [] })),
    saveSynced: (_, readings) =>
      Effect.sync(() => {
        synced.push([...readings]);
      }),
    saveManual: () => Effect.void,
    since: () => Effect.succeed([]),
    edit: () => Effect.sync(() => (exists ? entry : undefined)),
    remove: () => Effect.sync(() => exists),
    refreshProfile: () =>
      Effect.sync(() => {
        refreshes += 1;
      }),
    withWeightLock: (_, effect) =>
      Effect.suspend(() => {
        locks += 1;
        return effect;
      }),
  }),
);

const run = <A, E>(use: (health: Health['Service']) => Effect.Effect<A, E>) =>
  Effect.runPromise(
    Effect.service(Health).pipe(
      Effect.flatMap(use),
      Effect.provide(Health.layer.pipe(Layer.provide(memory))),
    ),
  );

beforeEach(() => {
  stored = [];
  synced = [];
  days = 0;
  refreshes = 0;
  locks = 0;
  exists = true;
});

describe('Health.sync', () => {
  it('counts every day sent, and one saved row for a date sent twice', async () => {
    const day = { date: '2026-09-10', activeKcal: 300, steps: 8000 };
    const summary = await run((health) => health.sync(user, { activity: [day, day], weights: [] }));

    expect(summary.daysWritten).toBe(2);
    expect(days).toBe(1);
  });

  it('reports what the person protected as skipped', async () => {
    stored = [{ measuredAt: at, kg: 79, source: 'manual' }];
    const weights = [{ measuredAt: at, kg: 80 }];
    const summary = await run((health) => health.sync(user, { activity: [], weights }));

    expect(summary).toEqual({ daysWritten: 0, weightsWritten: 0, weightsSkipped: 1 });
    expect(synced).toEqual([]);
  });

  it('follows the scale, under the lock', async () => {
    await run((health) => health.sync(user, { activity: [], weights: [{ measuredAt: at, kg: 80 }] }));

    expect(synced).toHaveLength(1);
    expect(refreshes).toBe(1);
    expect(locks).toBe(1);
  });
});

describe('Health weights', () => {
  it('refuses to edit or delete a reading it cannot find, leaving the profile alone', async () => {
    exists = false;

    expect(await run((health) => Effect.flip(health.editWeight(user, id, 81)))).toBeInstanceOf(WeightNotFound);
    expect(await run((health) => Effect.flip(health.deleteWeight(user, id)))).toBeInstanceOf(WeightNotFound);
    expect(refreshes).toBe(0);
  });

  it('follows the scale after an edit and a deletion', async () => {
    await run((health) => health.editWeight(user, id, 81));
    await run((health) => health.deleteWeight(user, id));

    expect(refreshes).toBe(2);
  });
});
