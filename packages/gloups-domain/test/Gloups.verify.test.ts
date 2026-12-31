import * as Domain from '@alchemy.run/domain';
import type * as Aggregate from '@alchemy.run/domain/Aggregate';
import type * as Command from '@alchemy.run/domain/Command';
import type * as Decision from '@alchemy.run/domain/Decision';
import { expect, it } from '@effect/vitest';
import * as Arr from 'effect/Array';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Rec from 'effect/Record';
import * as Schema from 'effect/Schema';
import * as Stream from 'effect/Stream';
import * as TestClock from 'effect/testing/TestClock';

import { Account } from '../src/Account/Account.aggregate.ts';
import type { MealIdea, WeekMeal } from '../src/Ai/MealIdea.ts';
import type { BatchBrief, IdeasBrief, WeekBrief } from '../src/Ai/PlanWriter.ts';
import { Body } from '../src/Body/Body.aggregate.ts';
import { SaveProfile } from '../src/Body/SaveProfile.command.ts';
import { SyncHealth } from '../src/Body/SyncHealth.command.ts';
import { WeighedIn } from '../src/Body/WeighIn.command.ts';
import { CoachThread } from '../src/Coach/CoachThread.aggregate.ts';
import { CoachTurn } from '../src/Coach/CoachTurn.aggregate.ts';
import { CurrentPerson } from '../src/CurrentPerson.context.ts';
import { Day } from '../src/Day/Day.aggregate.ts';
import { FoodInput } from '../src/Day/limits.ts';
import { lineId } from '../src/Day/Meal.ts';
import { Erasure } from '../src/Erasure/Erasure.aggregate.ts';
import { Gloups, GloupsHandlers } from '../src/Gloups.model.ts';
import { GloupsApi } from '../src/GloupsApi.api.ts';
import { BatchConfirmed } from '../src/Kitchen/ConfirmBatch.command.ts';
import { Cooking } from '../src/Kitchen/Cooking.aggregate.ts';
import { BatchDrafted } from '../src/Kitchen/DraftBatch.command.ts';
import { Favorites } from '../src/Kitchen/Favorites.aggregate.ts';
import { KitchenRun } from '../src/Kitchen/KitchenRun.aggregate.ts';
import { KitchenRunId } from '../src/Kitchen/KitchenRun.id.ts';
import { FavoritePinned, PinFavorite } from '../src/Kitchen/PinFavorite.command.ts';
import { ShoppingList } from '../src/Kitchen/ShoppingList.aggregate.ts';
import { ShoppingItemsAdded } from '../src/Kitchen/StockUp.command.ts';
import type { BatchPlan, BatchRecipe } from '../src/rules/batch.ts';
import { brokenBy } from './broken-steps.ts';
import { answered, asked, cafe, one, said, says, two, wentBy } from './Coach.fixtures.ts';
import { monday, noon, rice, sam, tuesday } from './Day.fixtures.ts';
import { model, outside } from './Gloups.fixtures.ts';
import { heldDay, type HeldDay, historyOf } from './held-day.ts';
import { answering, dishes, idea, request, session, weekMeal } from './Kitchen.fixtures.ts';
import { done, part, riceItem } from './Reading.fixtures.ts';

/*
 * A search through the whole model, as it runs: a few commands someone can
 * send through the Api, one after the other, with all that reacts to them and a
 * model that always answers. After each, everything they have keeps its rules.
 */

const run = KitchenRunId.make('sam.w-1');

const plate = { title: 'Your lunch', items: [{ name: 'rice', quantity: '180 g' }], totalKcal: 230, proteinG: 5 };
const toBuy = {
  id: 'i-1',
  name: 'Rice',
  quantity: null,
  alternative: null,
  checked: false,
  plannedFor: null,
  usedFor: null,
  batchId: null,
  weekId: null,
};
const pinned = { id: 'f-1', kind: 'food', title: 'Rice', items: [rice], sourceMealId: null, sourceItemId: null } as const;

interface Held {
  readonly of: Aggregate.Any;
  readonly id: string;
  /** What it holds before the commands, unless it holds nothing yet. */
  readonly events?: readonly unknown[];
}

/** Everything `sam` can have, by the ids the commands below name. The days hold something at random. */
const held: readonly Held[] = [
  { of: Account, id: sam },
  { of: Body, id: sam, events: [WeighedIn.make({ at: noon, kg: 72 })] },
  { of: Day, id: monday },
  { of: Day, id: tuesday },
  { of: ShoppingList, id: sam, events: [ShoppingItemsAdded.make({ items: [toBuy] })] },
  { of: Favorites, id: sam, events: [FavoritePinned.make({ favorite: pinned })] },
  {
    of: Cooking,
    id: sam,
    events: [
      BatchConfirmed.make({ batch: session('w-2'), language: 'en' }),
      BatchDrafted.make({ batch: session('w-1') }),
    ],
  },
  { of: KitchenRun, id: run },
  { of: CoachThread, id: sam, events: wentBy(one) },
  { of: CoachTurn, id: one, events: [asked(), said({ text: 'Rice.', plate })] },
  { of: CoachTurn, id: two },
  { of: Erasure, id: sam },
];

const DayHolding = heldDay(['m-1', 'm-2']);

const Meal = Schema.Literals(['m-1', 'm-2']);
const Line = Schema.Literals([lineId('m-1', 0), lineId('m-1', 1), lineId('m-2', 0), 'i-1']);
const When = Schema.Literals([noon, noon + 60_000, noon + 86_400_000]);
const DayName = Schema.Literals([monday, tuesday]);
const DateName = Schema.Literals(['2026-12-21', '2026-12-22']);
const Pinned = Schema.Literals(['f-1', 'f-2']);
/** What the run writes is named after it. */
const Session = Schema.Literals(['w-1', 'w-2']);

const Slot = Schema.Struct({ date: DateName, mealType: Schema.Literals(['lunch', 'dinner', 'snack']) });

/**
 * Figures a food can have. The commands take any that is finite, and at 1e200
 * grams a sum of them is not: such a command dies, and records nothing.
 */
const Figure = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 2_000 }));
const figures = { kcal: Figure, proteinG: Figure, carbG: Figure, fatG: Figure, fiberG: Figure, alcoholG: Figure };
const FoodName = Schema.Literals(['Rice', 'Chicken', 'Oil']);
const Foods = Schema.Array(
  Schema.Struct({
    ...FoodInput.fields,
    name: FoodName,
    portion: Schema.Struct({ quantity: Figure, unit: Schema.Literals(['g', 'ml']), grams: Schema.NullOr(Figure), ...figures }),
    alternatives: Schema.Array(Schema.Struct({ name: FoodName, ...figures })).check(Schema.isMaxLength(2)),
  }),
).check(Schema.isMinLength(1), Schema.isMaxLength(3));

/** Few names and dates, so that what is sent meets what is there. Any other field takes whatever its command accepts. */
const few = {
  person: Schema.Literal(sam),
  day: DayName,
  from: DayName,
  to: DayName,
  shown: Schema.NullOr(DayName),
  days: Schema.Tuple([DayName]),
  mealId: Meal,
  newMealId: Schema.Literals(['m-2', 'm-3']),
  itemId: Line,
  itemIds: Schema.Tuple([Line]),
  readingId: Schema.Literals(['r-1', 'r-2']),
  items: Foods,
  name: FoodName,
  photos: Schema.Tuple([]),
  aim: Schema.Union([
    Schema.TaggedStruct('NewMeal', {
      evidence: Schema.Union([
        Schema.TaggedStruct('Words', { text: Schema.Literal('rice'), spoken: Schema.Boolean }),
        Schema.TaggedStruct('Photo', {
          key: Schema.Literals(['sam/m-1/0.jpg', 'sam/m-2/0.jpg']),
          note: Schema.Null,
          depth: Schema.Null,
        }),
      ]),
    }),
    Schema.TaggedStruct('MoreFoods', { text: Schema.Literal('a flan') }),
    Schema.TaggedStruct('Correction', { text: Schema.Literal('a flan') }),
  ]),
  at: When,
  eatenAt: When,
  activity: Schema.Array(Schema.Struct({ ...SyncHealth.fields.activity.value.fields, date: DateName })),
  weights: Schema.Array(Schema.Struct({ ...SyncHealth.fields.weights.value.fields, at: When })),
  profile: Schema.Struct({
    ...SaveProfile.fields.profile.fields,
    timeZone: Schema.Literals(['Europe/Paris', 'America/New_York']),
  }),
  batchId: Session,
  favorite: Schema.Struct({ ...PinFavorite.fields.favorite.fields, id: Pinned, items: Foods }),
  favoriteId: Pinned,
  plannedFor: Schema.NullOr(Schema.Struct({ ...Slot.fields, title: Schema.Literals(['Soup', 'Tart']) })),
  run: Schema.Literal(run),
  wish: Schema.Union([
    Schema.TaggedStruct('Ideas', Slot.fields),
    Schema.TaggedStruct('Week', { slots: Schema.Tuple([Slot, Slot]) }),
    Schema.TaggedStruct('Batch', {
      cookDate: Schema.Literal(request.cookDate),
      slots: Schema.Tuple([Slot, Slot]),
      people: Schema.Literals([1, 2]),
      inBox: Schema.Boolean,
    }),
    Schema.TaggedStruct('Dish', { batchId: Session, index: Schema.Literals([0, 1, 2]) }),
  ]),
  turn: Schema.Literals([one, two]),
};

/** What someone can send, each command as likely as another. */
const Sent = Schema.Union(
  Arr.map(GloupsApi.commands, (command) => {
    const named = Rec.filter(few, (_, name) => name in command.fields);
    return Schema.Struct({ ...command.fields, ...named });
  }),
);

/** A model that answers whatever it is asked, at once. */
const answers = model({
  voice: says(answered({ text: 'Rice.', plate })),
  reader: {
    text: () => Effect.succeed(cafe),
    photo: () => Stream.fromIterable([part(riceItem), done()]),
    foods: () => Effect.succeedSome([rice]),
    correction: () => Effect.succeed(cafe),
  },
  plans: {
    ideas: answering<IdeasBrief, MealIdea, readonly MealIdea[]>({ pieces: [], whole: [idea({ title: 'Soup' })] }).answer,
    week: answering<WeekBrief, WeekMeal, readonly WeekMeal[]>({
      pieces: [weekMeal({ title: 'Soup', slot: 0 })],
      whole: [weekMeal({ title: 'Soup', slot: 0 })],
    }).answer,
    batch: answering<BatchBrief, BatchRecipe, BatchPlan>({ pieces: dishes.recipes, whole: dishes }).answer,
  },
});

const everything = Gloups.layer(GloupsHandlers).pipe(
  Layer.provide(answers),
  Layer.provideMerge(outside().layer),
  Layer.provideMerge(Domain.InMemory),
);

interface Service {
  readonly send: (command: unknown) => Effect.Effect<unknown, { readonly _tag: string }, CurrentPerson>;
  readonly import: (id: string, events: readonly unknown[], options: { readonly commandId: string }) => Effect.Effect<unknown>;
  readonly get: (id: string) => Effect.Effect<unknown>;
}
/** An aggregate or a decision, out of a list that has lost their types. */
const serviceOf = (one: Aggregate.Any | Decision.Any) =>
  Effect.map(Effect.context(), (context) => Context.getUnsafe(context, one) as Service);

const { aggregates, decisions } = Gloups;
/** By the name of a command: what it is, and what decides on it. */
const deciders: Readonly<Record<string, { readonly command: Command.Any; readonly by: Aggregate.Any | Decision.Any }>> =
  Rec.fromEntries([
    ...Arr.flatMap(aggregates, (by) =>
      Arr.map(by.definition.commands, (command) => [command.tag, { command, by }] as const),
    ),
    ...Arr.map(decisions, (by) => [by.decisionName, { command: by.command, by }] as const),
  ]);

const broken = Effect.forEach(
  held,
  ({ id, of }) =>
    Effect.gen(function* () {
      const service = yield* serviceOf(of);
      const state = yield* service.get(id);
      return Arr.map(brokenBy({ of, state }), (rule) => `${id}: ${rule}`);
    }),
  { concurrency: 1 },
).pipe(Effect.map(Arr.flatten));

/** What there is before the commands: imported, so that nothing reacts to it. */
const hold = Effect.fn('hold')(function* (days: Readonly<Record<string, HeldDay>>) {
  for (const { events, id, of } of held) {
    const past = of === Day && days[id] !== undefined ? historyOf(days[id]) : (events ?? []);
    const service = yield* serviceOf(of);
    yield* service.import(id, past, { commandId: 'held' });
  }
  const rules = yield* broken;
  expect(rules).toEqual([]);
});

it('looks at everything a person can have', () => {
  expect(new Set(Arr.map(held, ({ of }) => of))).toEqual(new Set(aggregates));
});

it.effect.prop(
  'no few commands in a row break a rule, whatever reacts to them',
  {
    /** Someone who has a bit of everything, or nothing yet. */
    isNew: Schema.Boolean,
    onMonday: DayHolding,
    onTuesday: DayHolding,
    commands: Schema.Array(Sent).check(Schema.isMinLength(1), Schema.isMaxLength(6)),
  },
  ({ commands, isNew, onMonday, onTuesday }) =>
    Effect.gen(function* () {
      yield* TestClock.setTime(noon);
      if (!isNew) yield* hold({ [monday]: onMonday, [tuesday]: onTuesday });
      for (const sent of commands) {
        const { [sent._tag]: decided } = deciders;
        if (decided === undefined) return expect.unreachable(`nothing decides on ${sent._tag}`);
        const { by, command: Named } = decided;
        // A refusal is an answer like another. A command that dies fails the test.
        const service = yield* serviceOf(by);
        yield* service.send(Named.make(sent)).pipe(Effect.ignore);
        // The reactions have run before the clock moves.
        yield* TestClock.adjust('1 second');
        const rules = yield* broken;
        expect(rules).toEqual([]);
      }
    }).pipe(Effect.provideService(CurrentPerson, { personId: sam }), Effect.provide(everything)),
  { arbitrary: { runs: 5_000 } },
);
