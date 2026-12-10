import { beforeEach, describe, expect, it } from 'bun:test';
import type { Kitchen } from '@gloups/contracts';
import { Effect, Layer } from 'effect';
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

beforeEach(() => {
  calls = [];
  tier = 'free';
  paidUntil = null;
  exists = true;
  photosFail = false;
});

describe('Profiles.save', () => {
  it('stores nothing for a goal it refuses', async () => {
    const error = await Effect.runPromise(
      run((profiles) => Effect.flip(profiles.save(user, { ...input, expecting: true }))),
    );

    expect(error).toBeInstanceOf(GoalRefused);
    expect(error.reason).toBe('expecting');
    expect(calls).toEqual([]);
  });

  it('answers the budget computed from what was saved', async () => {
    const view = await Effect.runPromise(run((profiles) => profiles.save(user, input)));

    expect(calls).toEqual(['save']);
    expect(view.baseBudgetKcal).toBeGreaterThan(0);
    expect(toStored(view).targetWeightKg).toBe(68);
  });
});

describe('Profiles.tier', () => {
  it('reads paid and free', async () => {
    expect(await Effect.runPromise(run((profiles) => profiles.tier(user)))).toBe('free');

    tier = 'paid';
    expect(await Effect.runPromise(run((profiles) => profiles.tier(user)))).toBe('paid');
  });

  it('reads free once the paid period has ended', async () => {
    tier = 'paid';
    paidUntil = new Date(Date.now() - 1_000);
    expect(await Effect.runPromise(run((profiles) => profiles.tier(user)))).toBe('free');

    paidUntil = new Date(Date.now() + 60_000);
    expect(await Effect.runPromise(run((profiles) => profiles.tier(user)))).toBe('paid');
  });

  it('fails for an account that is gone', async () => {
    tier = undefined;

    expect(await Effect.runPromise(run((profiles) => Effect.flip(profiles.tier(user))))).toBeInstanceOf(
      AccountGone,
    );
  });
});

describe('Profiles.saveKitchen', () => {
  const kitchen = { equipment: [], allergies: [], dislikes: ' x ', pantry: ['Sel'] } as unknown as Kitchen;

  it('answers the tidied kitchen', async () => {
    const saved = await Effect.runPromise(run((profiles) => profiles.saveKitchen(user, kitchen)));

    expect(saved).toMatchObject({ dislikes: 'x', pantry: ['sel'] });
  });

  it('fails for an account that is gone', async () => {
    exists = false;

    expect(
      await Effect.runPromise(run((profiles) => Effect.flip(profiles.saveKitchen(user, kitchen)))),
    ).toBeInstanceOf(AccountGone);
  });
});

describe('Profiles.forget', () => {
  it('removes the files before the account', async () => {
    await Effect.runPromise(run((profiles) => profiles.forget(user)));

    expect(calls).toEqual(['photos', 'remove']);
  });

  it('keeps the account when the files could not go, so it can be asked again', async () => {
    photosFail = true;
    await Effect.runPromiseExit(run((profiles) => profiles.forget(user)));

    expect(calls).toEqual([]);
  });
});
