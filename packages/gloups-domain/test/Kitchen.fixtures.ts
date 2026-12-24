import * as Domain from '@alchemy.run/domain';
import { Story } from '@alchemy.run/domain/Story';
import { RuntimeContext } from 'alchemy/RuntimeContext';
import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Schema from 'effect/Schema';
import * as Stream from 'effect/Stream';

import { Account } from '../src/Account/Account.aggregate.ts';
import { AiFailure } from '../src/Ai/Failure.ts';
import type { MealIdea, WeekMeal } from '../src/Ai/MealIdea.ts';
import { type BatchBrief, type IdeasBrief, PlanWriter, type WeekBrief } from '../src/Ai/PlanWriter.ts';
import type { Written } from '../src/Ai/Written.ts';
import { Body } from '../src/Body/Body.aggregate.ts';
import { ProfileSaved } from '../src/Body/SaveProfile.command.ts';
import { AskingEstimate } from '../src/Day/AskingEstimate.decision.ts';
import { Day } from '../src/Day/Day.aggregate.ts';
import { DaySheet, DaySheetLive } from '../src/Day/DaySheet.view.ts';
import { EatingPlanned } from '../src/Day/EatingPlanned.decision.ts';
import { MovingMeal } from '../src/Day/MovingMeal.decision.ts';
import { MonthBook, MonthBookLive } from '../src/Journal/MonthBook.view.ts';
import { WeekPlan, WeekPlanLive } from '../src/Journal/WeekPlan.view.ts';
import { AskingKitchen } from '../src/Kitchen/AskingKitchen.decision.ts';
import { Cooking } from '../src/Kitchen/Cooking.aggregate.ts';
import { CookingSheet, CookingSheetLive } from '../src/Kitchen/CookingSheet.view.ts';
import type { CookingSession } from '../src/Kitchen/CookingSession.ts';
import { DroppingLines, DroppingLinesLive } from '../src/Kitchen/DroppingLines.policy.ts';
import { FavoriteList, FavoriteListLive } from '../src/Kitchen/FavoriteList.view.ts';
import { Favorites } from '../src/Kitchen/Favorites.aggregate.ts';
import { KitchenRun } from '../src/Kitchen/KitchenRun.aggregate.ts';
import { KitchenRunSheet, KitchenRunSheetLive } from '../src/Kitchen/KitchenRunSheet.view.ts';
import { PlacingBoxes, PlacingBoxesLive } from '../src/Kitchen/PlacingBoxes.policy.ts';
import { ReturningQuestion, ReturningQuestionLive } from '../src/Kitchen/ReturningQuestion.policy.ts';
import { ShoppingList } from '../src/Kitchen/ShoppingList.aggregate.ts';
import { ShoppingSheet, ShoppingSheetLive } from '../src/Kitchen/ShoppingSheet.view.ts';
import { StartingOver } from '../src/Kitchen/StartingOver.decision.ts';
import { WritingKitchen, WritingKitchenLive } from '../src/Kitchen/WritingKitchen.policy.ts';
import { type BatchPlan, type BatchRecipe, dealBoxes } from '../src/rules/batch.ts';
import type { Profile } from '../src/rules/profile.ts';
import { asSam, sam } from './Day.fixtures.ts';

export class KitchenModel extends Domain.Model('Kitchen', {
  aggregates: [Account, Body, Day, ShoppingList, Favorites, Cooking, KitchenRun],
  decisions: [AskingEstimate, EatingPlanned, MovingMeal, AskingKitchen, StartingOver],
  views: [DaySheet, MonthBook, WeekPlan, ShoppingSheet, FavoriteList, CookingSheet, KitchenRunSheet],
  policies: [DroppingLines, PlacingBoxes, WritingKitchen, ReturningQuestion],
}) {}

/** All it needs but `WritingKitchen`, whose deadline a test chooses. */
export const besides = Layer.mergeAll(
  DaySheetLive,
  MonthBookLive,
  WeekPlanLive,
  ShoppingSheetLive,
  FavoriteListLive,
  CookingSheetLive,
  KitchenRunSheetLive,
  DroppingLinesLive,
  PlacingBoxesLive,
  ReturningQuestionLive,
);
export const handlers = Layer.merge(besides, WritingKitchenLive);

/** Someone who writes nothing they were not told to. */
export const writer = (says: Partial<PlanWriter['Service']> = {}) =>
  Layer.succeed(
    PlanWriter,
    PlanWriter.of({
      ideas: () => Stream.die('not asked for ideas'),
      week: () => Stream.die('not asked for a week'),
      batch: () => Stream.die('not asked for a session'),
      ...says,
    }),
  );

export const storyWith = (says?: Partial<PlanWriter['Service']>) =>
  Story.make(KitchenModel, { layer: handlers.pipe(Layer.provide(writer(says))) });

export const story = storyWith();

interface Told<Piece, Whole> {
  readonly whole: Whole;
  readonly pieces: readonly Piece[];
}

/** An answer handed over piece by piece, and what the writer was asked with. */
export const answering = <Brief extends IdeasBrief | WeekBrief | BatchBrief, Piece, Whole>({
  pieces,
  whole,
}: Told<Piece, Whole>) => {
  const briefs: Brief[] = [];
  const answer = (brief: Brief): Stream.Stream<Written<Piece, Whole>> =>
    Stream.unwrap(
      Effect.sync(() => {
        briefs.push(brief);
        return Stream.fromIterable<Written<Piece, Whole>>([
          ...Arr.map(pieces, (part) => ({ _tag: 'Part', part }) as const),
          { _tag: 'Done', value: whole, model: 'a-model' },
        ]);
      }),
    );
  return { briefs, answer };
};

export const shopping = ShoppingList.ref(sam);
export const cooking = Cooking.ref(sam);
export const account = Account.ref(sam);

/** Monday the 21st, in the morning. */
export const now = Date.UTC(2026, 11, 21, 8);

export const profile: Profile = {
  sex: 'male',
  birthYear: 1992,
  heightCm: 180,
  weightKg: 75,
  activityLevel: 'moderate',
  goal: 'lose',
  rateKgPerWeek: 0.5,
  targetWeightKg: null,
  timeZone: 'Europe/Paris',
  expecting: false,
  skippedMoments: [],
};

/** Someone known to the app, that Monday. */
export const known = (said: Partial<Profile> = {}) =>
  [
    Story.clock(now),
    Story.given(Body.ref(sam), ProfileSaved.make({ profile: { ...profile, ...said } })),
    asSam,
  ] as const;

type Titled<Dish> = Partial<Dish> & { readonly title: string };

export const idea = ({ title, ...said }: Titled<MealIdea>): MealIdea => ({
  title,
  why: 'Crisp outside, soft inside.',
  minutes: 20,
  appliances: ['hob'],
  totalKcal: 400,
  proteinG: 30,
  carbG: 40,
  fatG: 15,
  fiberG: 6,
  ingredients: [{ name: `${title} filets`, quantity: '200 g', alternative: null }],
  steps: ['Brown it.', 'Serve it.'],
  ...said,
});

export const weekMeal = ({ slot, ...said }: Titled<MealIdea> & { readonly slot: number }): WeekMeal => ({
  ...idea(said),
  slot,
});

export const recipe = (said: Titled<BatchRecipe>): BatchRecipe => ({
  why: 'Keeps four days.',
  mealType: 'lunch',
  portions: 2,
  totalKcal: 560,
  proteinG: 28,
  carbG: 80,
  fatG: 12,
  fiberG: 16,
  appliances: ['hob'],
  freezes: true,
  reheat: '3 min in the microwave',
  finish: null,
  ...said,
});

/** A chili for the lunches and a chicken for the dinners. */
export const dishes: BatchPlan = {
  recipes: [
    recipe({ title: 'Chili sin carne, riz', finish: 'a little coriander' }),
    recipe({ title: 'Poulet rôti, patates douces', mealType: 'dinner', totalKcal: 590, appliances: ['oven'] }),
  ],
  steps: [
    { text: 'Roast the chicken', minutes: 40, appliance: 'oven', passive: true, recipe: 1 },
    { text: 'Brown the onions', minutes: 10, appliance: 'hob', passive: false, recipe: 0 },
    { text: 'Fill the boxes', minutes: 10, appliance: null, passive: false, recipe: null },
  ],
  shopping: [
    { name: 'Haricots rouges', quantity: '2 boîtes', alternative: null, recipes: [0] },
    { name: 'Filets de poulet', quantity: '300 g', alternative: 'escalopes de dinde', recipes: [1] },
    { name: 'Riz basmati', quantity: '400 g', alternative: null, recipes: [0] },
  ],
};

/** One dish written to take the place of the chili. */
export const dahl: BatchPlan = {
  recipes: [recipe({ title: 'Dahl de lentilles', portions: 3 })],
  steps: [{ text: 'Cook the lentils', minutes: 20, appliance: 'hob', passive: true, recipe: 0 }],
  shopping: [{ name: 'Lentilles corail', quantity: '300 g', alternative: null, recipes: [0] }],
};

/** Lunches and dinners of the two days after a Monday of cooking. */
export const request = {
  cookDate: '2026-12-21',
  people: 3,
  inBox: false,
  slots: [
    { date: '2026-12-22', mealType: 'lunch' },
    { date: '2026-12-22', mealType: 'dinner' },
    { date: '2026-12-23', mealType: 'lunch' },
    { date: '2026-12-23', mealType: 'dinner' },
  ],
} as const;

/** The session those dishes make, as it is proposed and then said yes to. */
export const session = (id: string): CookingSession => {
  const boxes = dealBoxes({ ...request, recipes: dishes.recipes });
  return { id, writtenBy: id, ...request, minutes: 60, ...dishes, boxes };
};

/** The model of a story that says when each piece of the answer comes. */
export const Teller = Domain.ExternalSystem('Teller', {
  next: { args: { kind: Schema.String }, success: Schema.Literals(['part', 'restarted', 'done', 'unreadable']) },
});

/**
 * A story where a writer hands its pieces over one at a time, each when the
 * story answers `Teller.next`: what happens in between can then be told.
 */
export const storyTold = (told: { readonly week?: readonly WeekMeal[]; readonly batch?: BatchPlan }) => {
  const telling = Layer.effect(
    PlanWriter,
    Effect.gen(function* () {
      const teller = yield* Teller;
      const tell = <Piece, Whole>(
        kind: string,
        { pieces, whole }: Told<Piece, Whole>,
      ): Stream.Stream<Written<Piece, Whole>, AiFailure> => {
        let at = 0;
        const next = teller.next({ kind }).pipe(
          Effect.provide(RuntimeContext.phantom),
          Effect.flatMap((said): Effect.Effect<Written<Piece, Whole>, AiFailure> => {
            if (said === 'unreadable') return Effect.fail(AiFailure.make({ code: 'ai_unreadable' }));
            if (said === 'restarted') return Effect.succeed({ _tag: 'Restarted' });
            if (said === 'done') return Effect.succeed({ _tag: 'Done', value: whole, model: 'a-model' });
            const part = pieces[at];
            at += 1;
            return part === undefined ? Effect.die('nothing left to tell') : Effect.succeed({ _tag: 'Part', part });
          }),
        );
        return Stream.fromEffectRepeat(next).pipe(Stream.takeUntil((written) => written._tag === 'Done'));
      };
      const { batch = dishes, week = [] } = told;
      return PlanWriter.of({
        ideas: () => Stream.die('not asked for ideas'),
        week: () => tell('week', { whole: week, pieces: week }),
        batch: () => tell('batch', { whole: batch, pieces: batch.recipes }),
      });
    }),
  );
  return Story.make(KitchenModel, { layer: handlers.pipe(Layer.provide(telling)), stub: [Teller] });
};

const answered = (kind: 'week' | 'batch') => (said: 'part' | 'restarted' | 'done' | 'unreadable') =>
  [Story.call(Teller.next, { kind }), Story.succeed(Teller.next, said)] as const;

export const toldWeek = answered('week');
export const toldBatch = answered('batch');
