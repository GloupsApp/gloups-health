import { beforeEach, describe, expect, it } from 'bun:test';
import type { Batch, BatchAnswer, BatchRequest } from '@gloups/contracts';
import { Effect, Layer } from 'effect';
import { UserId } from '../../shared/domain/user-id';
import { BatchId, type BatchLine } from '../domain/batch';
import { BatchNotFound, BatchNotWritten, RecipeNotFound } from '../domain/errors';
import { BatchSessions } from './batch-sessions';
import { BatchWriter, type BatchBrief } from './batch-writer';
import { Batches, type BatchEvent } from './batches';
import { CoachAllowance } from './coach-allowance';
import { CookingContext } from './cooking-context';
import { Pantry } from './pantry';
import { PlannedMeals } from './planned-meals';
import { ShoppingItems } from './shopping-items';

const user = UserId.make('user-1');
const id = BatchId.make('batch-1');
const recipe = { title: 'Chili', mealType: 'lunch', portions: 2 } as BatchAnswer['recipes'][number];
const answer: BatchAnswer = {
  recipes: [recipe],
  steps: [],
  shopping: [{ name: 'Riz', quantity: null, alternative: null, recipes: [0] }],
};
const request: BatchRequest = {
  cookDate: '2026-09-06',
  slots: [{ date: '2026-09-07', mealType: 'lunch' }],
  people: 1,
  inBox: false,
};
const session: Batch = {
  ...answer,
  id,
  cookDate: request.cookDate,
  minutes: 60,
  people: 1,
  boxes: [],
  confirmed: false,
  inBox: false,
};

let written: BatchAnswer | null;
let broken: boolean;
let briefs: BatchBrief[];
let limit: number | null;
let released: number;
let events: BatchEvent[];
let stored: Batch | undefined;
let held: boolean;
let updated: Batch | undefined;
let calls: string[];
let added: BatchLine[][];
let joined: BatchLine[][];

const note = (name: string) =>
  Effect.sync(() => {
    calls.push(name);
  });

const memory = Layer.mergeAll(
  Layer.succeed(
    BatchSessions,
    BatchSessions.of({
      findDraft: () => Effect.sync(() => (stored === undefined ? undefined : { batch: stored, slots: [] })),
      latestDraft: () => Effect.succeed(null),
      latestConfirmed: () => Effect.succeed(null),
      replaceDrafts: () => note('replaceDrafts').pipe(Effect.as(session)),
      updateDraft: () => note('updateDraft').pipe(Effect.andThen(Effect.sync(() => updated))),
      lock: () => Effect.sync(() => stored),
      hold: () => Effect.sync(() => held),
      placeBoxes: () => note('placeBoxes'),
      addLines: (_, __, lines) =>
        Effect.sync(() => {
          added.push([...lines]);
        }),
      joinLines: (_, __, lines) =>
        Effect.sync(() => {
          joined.push([...lines]);
        }),
      confirm: () => note('confirm'),
      remove: () => note('remove'),
    }),
  ),
  Layer.succeed(
    BatchWriter,
    BatchWriter.of({
      write: (brief, onRecipe) =>
        Effect.gen(function* () {
          briefs.push(brief);
          if (broken) return yield* Effect.die('model down');
          if (written !== null) yield* onRecipe(recipe);
          return written;
        }),
    }),
  ),
  Layer.succeed(
    CoachAllowance,
    CoachAllowance.of({
      consume: () => Effect.sync(() => ({ used: 1, limit, remaining: limit })),
      release: () =>
        Effect.sync(() => {
          released += 1;
        }),
    }),
  ),
  Layer.succeed(
    CookingContext,
    CookingContext.of({
      read: () =>
        Effect.succeed({
          kitchen: {} as never,
          skipped: [],
          budget: { baseBudgetKcal: 2000, proteinG: 100, carbG: 250, fatG: 70, fiberG: 30 },
          recentTitles: [],
        }),
      readDays: () => Effect.die('unused'),
    }),
  ),
  Layer.succeed(Pantry, Pantry.of({ read: () => Effect.succeed([]) })),
  Layer.succeed(
    PlannedMeals,
    PlannedMeals.of({
      list: () => Effect.die('unused'),
      find: () => Effect.die('unused'),
      fillSlot: () => Effect.die('unused'),
      clearUneaten: () => Effect.die('unused'),
      remove: () => Effect.die('unused'),
      markEaten: () => Effect.die('unused'),
      withPlanLock: (_, effect) => effect,
    }),
  ),
  Layer.succeed(
    ShoppingItems,
    ShoppingItems.of({
      list: () => Effect.die('unused'),
      add: () => Effect.die('unused'),
      plannedLines: () => Effect.die('unused'),
      waiting: () => Effect.succeed([]),
      addPlannedLines: () => Effect.die('unused'),
      check: () => Effect.die('unused'),
      remove: () => Effect.die('unused'),
      clear: () => Effect.die('unused'),
    }),
  ),
);

const run = <A, E>(use: (batches: Batches['Service']) => Effect.Effect<A, E>) =>
  Effect.runPromise(
    Effect.service(Batches).pipe(
      Effect.flatMap(use),
      Effect.provide(Batches.layer.pipe(Layer.provide(memory))),
    ),
  );

const emit = (event: BatchEvent) =>
  Effect.sync(() => {
    events.push(event);
  });

beforeEach(() => {
  written = answer;
  broken = false;
  briefs = [];
  limit = 3;
  released = 0;
  events = [];
  stored = session;
  held = true;
  updated = session;
  calls = [];
  added = [];
  joined = [];
});

describe('Batches.compose', () => {
  it('opens the stream, hands over each dish, then the whole session', async () => {
    await run((batches) => batches.compose(user, request, 'fr', emit));

    expect(events.map(({ type }) => type)).toEqual(['started', 'recipe', 'done']);
    expect(calls).toEqual(['replaceDrafts']);
  });

  it('gives the question back when nothing can be cooked', async () => {
    written = null;
    const error = await run((batches) => Effect.flip(batches.compose(user, request, 'fr', emit)));

    expect(error).toBeInstanceOf(BatchNotWritten);
    expect(released).toBe(1);
    expect(calls).toEqual([]);
  });

  it('gives the question back when the model breaks', async () => {
    broken = true;
    await run((batches) => Effect.exit(batches.compose(user, request, 'fr', emit)));

    expect(released).toBe(1);
    expect(calls).toEqual([]);
  });

  it('gives nothing back to someone without a limit', async () => {
    written = null;
    limit = null;
    await run((batches) => Effect.flip(batches.compose(user, request, 'fr', emit)));

    expect(released).toBe(0);
  });
});

describe('Batches.swap', () => {
  it('writes one dish into the proposal already there', async () => {
    await run((batches) => batches.swap(user, id, 0, 'fr', emit));

    expect(briefs[0]?.swap?.index).toBe(0);
    expect(calls).toEqual(['updateDraft']);
  });

  it('refuses a proposal it cannot find, before asking the model', async () => {
    stored = undefined;
    const error = await run((batches) => Effect.flip(batches.swap(user, id, 0, 'fr', emit)));

    expect(error).toBeInstanceOf(BatchNotFound);
    expect(briefs).toHaveLength(0);
  });

  it('refuses a dish past the end, before asking the model', async () => {
    const error = await run((batches) => Effect.flip(batches.swap(user, id, 5, 'fr', emit)));

    expect(error).toBeInstanceOf(RecipeNotFound);
    expect(briefs).toHaveLength(0);
  });

  it('refuses a proposal said yes to while the model was writing', async () => {
    updated = undefined;
    const error = await run((batches) => Effect.flip(batches.swap(user, id, 0, 'fr', emit)));

    expect(error).toBeInstanceOf(BatchNotFound);
  });
});

describe('Batches.confirm', () => {
  it('places the boxes, fills the list, then says yes', async () => {
    const batch = await run((batches) => batches.confirm(user, id, 'fr'));

    expect(batch.confirmed).toBe(true);
    expect(calls).toEqual(['placeBoxes', 'confirm']);
    expect(added[0]?.map(({ name }) => name)).toEqual(['Riz']);
  });

  it('changes nothing the second time', async () => {
    stored = { ...session, confirmed: true };
    const batch = await run((batches) => batches.confirm(user, id, 'fr'));

    expect(batch.confirmed).toBe(true);
    expect(calls).toEqual([]);
    expect(added).toHaveLength(0);
  });

  it('refuses a session it cannot find', async () => {
    stored = undefined;
    const error = await run((batches) => Effect.flip(batches.confirm(user, id, 'fr')));

    expect(error).toBeInstanceOf(BatchNotFound);
  });
});

describe('Batches.remove', () => {
  it('calls the session off', async () => {
    await run((batches) => batches.remove(user, id));

    expect(calls).toEqual(['remove']);
  });

  it('refuses a session it cannot find', async () => {
    held = false;
    const error = await run((batches) => Effect.flip(batches.remove(user, id)));

    expect(error).toBeInstanceOf(BatchNotFound);
  });
});
