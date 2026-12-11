import { beforeEach, describe, expect, it } from 'bun:test';
import type { Kitchen } from '@gloups/contracts';
import { Clock, DateTime, Effect, Layer } from 'effect';
import { UserId } from '../../shared/domain/user-id';
import { AccountGone, GoalRefused } from '../domain/errors';
import { toStored, type ProfileInput } from '../domain/profile';
import { AccountFiles } from './account-files';
import { ProfileStore } from './profile-store';
import { Profiles } from './profiles';

const user = UserId.make('user-1');
const input: ProfileInput = {
  sex: 'female',
  birthYear: 1990,
  heightCm: 168,
  weightKg: 75,
  activityLevel: 'light',
  goal: 'lose',
  rateKgPerWeek: 0.25,
  targetWeightKg: 68,
  timeZone: 'Europe/Paris',
  expecting: false,
  skippedMoments: [],
};

let calls: string[];
let tier: string | undefined;
let paidUntil: Date | null;
let exists: boolean;
let photosFail: boolean;

const note = (name: string) =>
  Effect.sync(() => {
    calls.push(name);
  });

const memory = Layer.merge(
  Layer.succeed(
    ProfileStore,
    ProfileStore.of({
      save: () => note('save').pipe(Effect.as(0)),
      find: () => Effect.undefined,
      tier: () => Effect.sync(() => (tier === undefined ? undefined : { tier, paidUntil })),
      kitchen: () => Effect.die('unused'),
      saveKitchen: () => Effect.sync(() => exists),
      healthConsent: () => Effect.succeed(null),
      saveHealthConsent: () => Effect.sync(() => exists),
      activitySince: () => Effect.succeed([]),
      remove: () => note('remove'),
    }),
  ),
  Layer.succeed(
    AccountFiles,
    AccountFiles.of({
      removeAll: () => (photosFail ? Effect.die('disk full') : note('photos')),
    }),
  ),
);

const run = <A, E>(use: (profiles: Profiles['Service']) => Effect.Effect<A, E>) =>
  Effect.service(Profiles).pipe(
    Effect.flatMap(use),
    Effect.provide(Profiles.layer.pipe(Layer.provide(memory))),
  );

/** A JavaScript date at the given epoch milliseconds. */
const at = (ms: number): Date => DateTime.toDate(DateTime.makeUnsafe(ms));

beforeEach(() => {
  calls = [];
  tier = 'free';
  paidUntil = null;
  exists = true;
  photosFail = false;
});

describe('Profiles.save', () => {
  it('stores nothing for a goal it refuses', () =>
    Effect.gen(function* () {
      const error = yield* run((profiles) => Effect.flip(profiles.save(user, { ...input, expecting: true })));

      expect(error).toBeInstanceOf(GoalRefused);
      expect(error.reason).toBe('expecting');
      expect(calls).toEqual([]);
    }).pipe(Effect.runPromise));

  it('answers the budget computed from what was saved', () =>
    Effect.gen(function* () {
      const view = yield* run((profiles) => profiles.save(user, input));

      expect(calls).toEqual(['save']);
      expect(view.baseBudgetKcal).toBeGreaterThan(0);
      expect(toStored(view).targetWeightKg).toBe(68);
    }).pipe(Effect.runPromise));
});

describe('Profiles.tier', () => {
  it('reads paid and free', () =>
    Effect.gen(function* () {
      const free = yield* run((profiles) => profiles.tier(user));
      expect(free).toBe('free');

      tier = 'paid';
      const paid = yield* run((profiles) => profiles.tier(user));
      expect(paid).toBe('paid');
    }).pipe(Effect.runPromise));

  it('reads free once the paid period has ended', () =>
    Effect.gen(function* () {
      tier = 'paid';
      paidUntil = at((yield* Clock.currentTimeMillis) - 1_000);
      const ended = yield* run((profiles) => profiles.tier(user));
      expect(ended).toBe('free');

      paidUntil = at((yield* Clock.currentTimeMillis) + 60_000);
      const running = yield* run((profiles) => profiles.tier(user));
      expect(running).toBe('paid');
    }).pipe(Effect.runPromise));

  it('fails for an account that is gone', () =>
    Effect.gen(function* () {
      tier = undefined;

      const error = yield* run((profiles) => Effect.flip(profiles.tier(user)));
      expect(error).toBeInstanceOf(AccountGone);
    }).pipe(Effect.runPromise));
});

describe('Profiles.saveKitchen', () => {
  const kitchen = { equipment: [], allergies: [], dislikes: ' x ', pantry: ['Sel'] } as unknown as Kitchen;

  it('answers the tidied kitchen', () =>
    Effect.gen(function* () {
      const saved = yield* run((profiles) => profiles.saveKitchen(user, kitchen));

      expect(saved).toMatchObject({ dislikes: 'x', pantry: ['sel'] });
    }).pipe(Effect.runPromise));

  it('fails for an account that is gone', () =>
    Effect.gen(function* () {
      exists = false;

      const error = yield* run((profiles) => Effect.flip(profiles.saveKitchen(user, kitchen)));
      expect(error).toBeInstanceOf(AccountGone);
    }).pipe(Effect.runPromise));
});

describe('Profiles.forget', () => {
  it('removes the files before the account', () =>
    Effect.gen(function* () {
      yield* run((profiles) => profiles.forget(user));

      expect(calls).toEqual(['photos', 'remove']);
    }).pipe(Effect.runPromise));

  it('keeps the account when the files could not go, so it can be asked again', () =>
    Effect.gen(function* () {
      photosFail = true;
      yield* Effect.exit(run((profiles) => profiles.forget(user)));

      expect(calls).toEqual([]);
    }).pipe(Effect.runPromise));
});
