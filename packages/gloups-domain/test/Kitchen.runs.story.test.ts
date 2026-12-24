import { Story } from '@alchemy.run/domain/Story';
import { describe, expect, it } from '@effect/vitest';
import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';
import * as Stream from 'effect/Stream';
import * as Str from 'effect/String';

import { PlanStarted } from '../src/Account/RecordStoreEvent.command.ts';
import { QuestionReserved } from '../src/Account/QuestionReserved.event.ts';
import { QuotaExhausted } from '../src/Account/QuotaExhausted.rejection.ts';
import { QuestionReturned } from '../src/Account/ReturnAllowance.command.ts';
import { KitchenSet } from '../src/Account/ChangeKitchen.command.ts';
import { AiFailure } from '../src/Ai/Failure.ts';
import type { MealIdea, WeekMeal } from '../src/Ai/MealIdea.ts';
import type { IdeasBrief, WeekBrief } from '../src/Ai/PlanWriter.ts';
import { unknownBody } from '../src/Body/Body.state.ts';
import { Day } from '../src/Day/Day.aggregate.ts';
import { dayOf } from '../src/Day/Day.id.ts';
import { emptyDay } from '../src/Day/Day.state.ts';
import { MealLogged } from '../src/Day/LogMeal.command.ts';
import { newMeal } from '../src/Day/Meal.ts';
import { FastNoted } from '../src/Day/NoteFast.command.ts';
import { MealPlanned } from '../src/Day/PlanMeal.command.ts';
import { AskKitchen, KitchenAsked, KitchenRunStarted } from '../src/Kitchen/AskKitchen.command.ts';
import { CancelRun, RunCancelled } from '../src/Kitchen/CancelRun.command.ts';
import { BatchDrafted } from '../src/Kitchen/DraftBatch.command.ts';
import { EndRun, RunEnded } from '../src/Kitchen/EndRun.command.ts';
import { RunFailed } from '../src/Kitchen/FailRun.command.ts';
import { KitchenRun } from '../src/Kitchen/KitchenRun.aggregate.ts';
import { KitchenRunId } from '../src/Kitchen/KitchenRun.id.ts';
import { KitchenRunSheet } from '../src/Kitchen/KitchenRunSheet.view.ts';
import { RestartRun, RunRestarted } from '../src/Kitchen/RestartRun.command.ts';
import { PantrySet } from '../src/Kitchen/ChangePantry.command.ts';
import { ShoppingItemsAdded } from '../src/Kitchen/StockUp.command.ts';
import type { Part } from '../src/Kitchen/Wish.ts';
import { PartWritten, WritePart } from '../src/Kitchen/WritePart.command.ts';
import { NotYours } from '../src/NotYours.rejection.ts';
import { daySummary } from '../src/rules/day.ts';
import { DEFAULT_KITCHEN } from '../src/rules/kitchen.ts';
import type { MealType } from '../src/rules/meal.ts';
import { planOf } from '../src/rules/planned.ts';
import type { Profile } from '../src/rules/profile.ts';
import { FREE_QUESTIONS_PER_WEEK } from '../src/rules/quota.ts';
import { asAlex, asSam, food, sam } from './Day.fixtures.ts';
import {
  account,
  answering,
  cooking,
  dishes,
  idea,
  known,
  now,
  profile,
  request,
  shopping,
  story,
  storyTold,
  storyWith,
  toldBatch,
  toldWeek,
  weekMeal,
} from './Kitchen.fixtures.ts';

const runId = KitchenRunId.make('sam.r-1');
const run = KitchenRun.ref(runId);
const tuesday = '2026-12-22';
const wednesday = '2026-12-23';
const dayAt = (date: string) => Day.ref(dayOf(sam, date));

const ideasFor = (mealType: MealType) =>
  AskKitchen.make({ run: runId, wish: { _tag: 'Ideas', date: tuesday, mealType }, language: 'en' });
const weekOf = (...slots: readonly { readonly date: string; readonly mealType: MealType }[]) =>
  AskKitchen.make({ run: runId, wish: { _tag: 'Week', slots }, language: 'en' });

const reserved = QuestionReserved.make({ runId: 'kitchen/r-1', week: '2026-12-21' });
const returned = (wasted: boolean) => QuestionReturned.make({ runId: 'kitchen/r-1', wasted });
/** What the asking itself records, and the first attempt. */
const begun = ({ language, wish }: AskKitchen) =>
  [KitchenAsked.make({ wish, language }), RunRestarted.make({ attempt: 1 })] as const;
const started = Story.then(cooking, KitchenRunStarted.make({ run: runId }));
const paid = Story.then(account, reserved);
const givenBack = Story.then(account, reserved, returned(false));
/** Given back too, but counted: the model was paid for it. */
const wasted = Story.then(account, reserved, returned(true));
const written = (part: Part) => PartWritten.make({ part });
const isDone = RunEnded.make({ outcome: 'done' });

/** What is left of that Tuesday for someone like that. */
const left = (said: Partial<Profile> = {}) => {
  const body = { ...unknownBody, startedAt: now, profile: { ...profile, ...said } };
  return daySummary({ date: tuesday, day: emptyDay, body, now }).remainingKcal;
};

const ideasFrom = (ideas: readonly MealIdea[], pieces = ideas) =>
  answering<IdeasBrief, MealIdea, readonly MealIdea[]>({ whole: ideas, pieces });
const weekFrom = (meals: readonly WeekMeal[], pieces = meals) =>
  answering<WeekBrief, WeekMeal, readonly WeekMeal[]>({ whole: meals, pieces });

/** A meal of the week on its day, and what it needs on the list. */
const planned = (date: string, mealType: MealType, title: string, said: Partial<MealIdea> = {}) => {
  const { ingredients, minutes, steps, why } = idea({ title, ...said });
  const plan = planOf({
    title,
    totalKcal: 400,
    proteinG: 30,
    carbG: 40,
    fatG: 15,
    fiberG: 6,
    minutes,
    ingredients,
    steps,
    description: why,
  });
  return {
    part: written({ _tag: 'Meal', date, plan: { ...plan, mealType } }),
    onDay: MealPlanned.make({ plan: { ...plan, mealType } }),
    toBuy: ShoppingItemsAdded.make({
      items: Arr.map(ingredients, (line, at) => ({
        ...line,
        id: `sam.r-1:${date}:${mealType}.${at}`,
        checked: false,
        plannedFor: { date, mealType, title },
        usedFor: null,
        batchId: null,
        weekId: 'r-1',
      })),
    }),
  };
};

describe('ideas', () => {
  it.effect('are sized for their part of the day, those too big left out', () => {
    const share = Math.round(left() * 0.27);
    const [fish, curry, raclette] = [
      idea({ title: 'Fish', totalKcal: share }),
      idea({ title: 'Curry', totalKcal: share + 40 }),
      idea({ title: 'Raclette', totalKcal: Math.round(left() * 0.5) }),
    ];
    const { answer, briefs } = ideasFrom([fish, curry, raclette]);
    const ask = ideasFor('dinner');
    return storyWith({ ideas: answer })(
      ...known(),
      Story.given(account, KitchenSet.make({ kitchen: { ...DEFAULT_KITCHEN, diet: 'vegetarian' } })),
      Story.when(ask),
      Story.then(
        run,
        ...begun(ask),
        written({ _tag: 'Idea', idea: fish }),
        written({ _tag: 'Idea', idea: curry }),
        isDone,
      ),
      started,
      paid,
      Story.view(KitchenRunSheet, run, (sheet) => {
        expect(sheet).toMatchObject({ status: 'done', wish: ask.wish, failure: null });
        expect(sheet.parts).toHaveLength(2);
        const brief = briefs.at(-1);
        expect(brief).toMatchObject({ person: sam, language: 'en', date: tuesday, mealType: 'dinner' });
        expect(brief?.kitchen.diet).toBe('vegetarian');
        expect(Math.abs((brief?.target.kcal ?? 0) - share)).toBeLessThanOrEqual(1);
      }),
    );
  });

  it.effect('keep a snack to its part, and give the meals gone without to the others', () => {
    const size = (mealType: MealType, said: Partial<Profile> = {}, ...fasted: readonly FastNoted[]) => {
      const { answer, briefs } = ideasFrom([]);
      const ask = ideasFor(mealType);
      return {
        briefs,
        told: storyWith({ ideas: answer })(
          ...known(said),
          Story.given(dayAt(tuesday), ...fasted),
          Story.when(ask),
          Story.then(run, ...begun(ask), isDone),
          started,
          paid,
        ),
      };
    };
    const snack = size('snack');
    const lunch = size('lunch', { skippedMoments: ['breakfast'] });
    const dinner = size(
      'dinner',
      { skippedMoments: ['breakfast'] },
      FastNoted.make({ mealType: 'lunch', fasted: true }),
    );
    const sized = ({ briefs }: { readonly briefs: readonly IdeasBrief[] }) => briefs.at(-1)?.target.kcal ?? 0;
    return snack.told.pipe(
      Effect.andThen(lunch.told),
      Effect.andThen(dinner.told),
      Effect.map(() => {
        const all = left({ skippedMoments: ['breakfast'] });
        expect(Math.abs(sized(snack) - left() * 0.1)).toBeLessThanOrEqual(1);
        expect(Math.abs(sized(lunch) - (all * 0.28) / 0.8)).toBeLessThanOrEqual(1);
        expect(Math.abs(sized(dinner) - (all * 0.27) / 0.52)).toBeLessThanOrEqual(1);
      }),
    );
  });

  it.effect('are three at most, and the whole answer counts when no piece came', () => {
    const five = Arr.map(['a', 'b', 'c', 'd', 'e'], (title) => idea({ title }));
    const { answer } = ideasFrom(five, []);
    const ask = ideasFor('dinner');
    return storyWith({ ideas: answer })(
      ...known(),
      Story.when(ask),
      Story.then(
        run,
        ...begun(ask),
        ...Arr.map(five.slice(0, 3), (one) => written({ _tag: 'Idea', idea: one })),
        isDone,
      ),
      started,
      paid,
    );
  });

  it.effect('are not asked for on a full day, and cost nothing', () => {
    const ask = ideasFor('dinner');
    const feast = MealLogged.make({
      meal: newMeal({
        id: 'm-1',
        eatenAt: now,
        mealType: 'lunch',
        source: 'text',
        title: 'Feast',
        spread: 0,
        model: null,
        scale: null,
        photos: [],
        foods: [food({ name: 'Feast', kcal: 5000 })],
      }),
    });
    return story(
      ...known(),
      Story.given(dayAt(tuesday), feast),
      Story.when(ask),
      Story.then(run, ...begun(ask), RunEnded.make({ outcome: 'full' })),
      started,
      givenBack,
    );
  });

  it.effect('do not come again from what was eaten or planned lately', () => {
    const { answer, briefs } = ideasFrom([]);
    const ask = ideasFor('dinner');
    const meal = (date: string, title: string) =>
      Story.given(
        dayAt(date),
        MealLogged.make({
          meal: newMeal({
            id: `m-${title}`,
            eatenAt: Date.parse(`${date}T12:00:00.000Z`),
            mealType: 'lunch',
            source: 'text',
            title,
            spread: 0,
            model: null,
            scale: null,
            photos: [],
            foods: [food({ name: title, kcal: 300 })],
          }),
        }),
      );
    const plan = (date: string, title: string) =>
      Story.given(dayAt(date), MealPlanned.make({ plan: { ...planOf({ title, totalKcal: 300 }), mealType: 'snack' } }));
    return storyWith({ ideas: answer })(
      ...known(),
      meal('2026-12-06', 'Too long ago'),
      meal('2026-12-07', 'Tajine'),
      meal('2026-12-20', 'Soup'),
      meal('2026-12-21', 'Tajine'),
      plan('2026-12-24', 'Soup'),
      plan('2026-12-28', 'Tart'),
      plan('2026-12-29', 'Too far ahead'),
      Story.when(ask),
      Story.then(run, ...begun(ask), isDone),
      started,
      paid,
      Story.view(KitchenRunSheet, run, () => {
        expect(briefs.at(-1)?.recentTitles).toEqual(['Tart', 'Soup', 'Tajine']);
      }),
    );
  });

  it.effect('give the question back when none can be read, and start over with the answer', () => {
    const ask = ideasFor('dinner');
    const [first, second] = [idea({ title: 'First' }), idea({ title: 'Second' })];
    return Effect.andThen(
      storyWith({ ideas: () => Stream.fail(AiFailure.make({ code: 'ai_unreadable' })) })(
        ...known(),
        Story.when(ask),
        Story.then(run, ...begun(ask), RunFailed.make({ reason: 'ai_unreadable' })),
        started,
        wasted,
      ),
      storyWith({
        ideas: () =>
          Stream.make({ _tag: 'Part', part: first }, { _tag: 'Restarted' }, { _tag: 'Part', part: second }).pipe(
            Stream.concat(Stream.fail(AiFailure.make({ code: 'ai_unreadable' }))),
          ),
      })(
        ...known(),
        Story.when(ask),
        // What came through stands, even if the rest cannot be read.
        Story.then(
          run,
          ...begun(ask),
          written({ _tag: 'Idea', idea: first }),
          RunRestarted.make({ attempt: 1 }),
          written({ _tag: 'Idea', idea: second }),
          isDone,
        ),
        started,
        paid,
        Story.view(KitchenRunSheet, run, { parts: [{ _tag: 'Idea', idea: second }] }),
      ),
    );
  });
});

describe('a week', () => {
  const [lunch, dinner, late] = [
    { date: tuesday, mealType: 'lunch' },
    { date: tuesday, mealType: 'dinner' },
    { date: wednesday, mealType: 'dinner' },
  ] as const;

  it.effect('lands on its days as it is written, with its shopping', () => {
    const { answer, briefs } = weekFrom([
      weekMeal({ slot: 0, title: 'Chicken' }),
      weekMeal({ slot: 1, title: 'Salmon' }),
      // One meal a moment, none past its part of the day, and none for a moment nobody asked for.
      weekMeal({ slot: 1, title: 'Trout' }),
      weekMeal({ slot: 2, title: 'Raclette', totalKcal: 1900 }),
      weekMeal({ slot: 7, title: 'Ghost' }),
    ]);
    const ask = weekOf(lunch, dinner, late, lunch);
    const [chicken, salmon] = [planned(tuesday, 'lunch', 'Chicken'), planned(tuesday, 'dinner', 'Salmon')];
    return storyWith({ week: answer })(
      ...known(),
      Story.given(shopping, PantrySet.make({ pantry: ['sel'] })),
      Story.when(ask),
      Story.then(
        run,
        KitchenAsked.make({ wish: { _tag: 'Week', slots: [lunch, dinner, late] }, language: 'en' }),
        RunRestarted.make({ attempt: 1 }),
        chicken.part,
        salmon.part,
        isDone,
      ),
      Story.then(dayAt(tuesday), chicken.onDay, salmon.onDay),
      Story.then(shopping, chicken.toBuy, salmon.toBuy),
      started,
      paid,
      Story.view(KitchenRunSheet, run, () => {
        const slots = briefs.at(-1)?.slots ?? [];
        expect(Arr.map(slots, ({ date, mealType }) => [date, mealType])).toEqual([
          [tuesday, 'lunch'],
          [tuesday, 'dinner'],
          [wednesday, 'dinner'],
        ]);
        expect(Arr.map(slots, ({ target }) => target.kcal)).toEqual([
          Math.round(left() * 0.28),
          Math.round(left() * 0.27),
          Math.round(left() * 0.27),
        ]);
      }),
    );
  });

  it.effect('buys what two of its meals share for both, but not what was already waiting', () => {
    const rice = { ingredients: [{ name: 'Rice', quantity: '100 g', alternative: null }] };
    const { answer } = weekFrom([
      weekMeal({ slot: 0, title: 'Chicken', ...rice }),
      weekMeal({ slot: 1, title: 'Salmon', ...rice }),
    ]);
    const [chicken, salmon] = [planned(tuesday, 'lunch', 'Chicken', rice), planned(tuesday, 'dinner', 'Salmon', rice)];
    const ask = weekOf(lunch, dinner);
    const typed = {
      quantity: null,
      alternative: null,
      checked: false,
      plannedFor: null,
      usedFor: null,
      batchId: null,
      weekId: null,
    };
    const buying = (waiting: string, ...bought: readonly ShoppingItemsAdded[]) =>
      storyWith({ week: answer })(
        ...known(),
        Story.given(shopping, ShoppingItemsAdded.make({ items: [{ ...typed, id: 'i-1', name: waiting }] })),
        Story.when(ask),
        Story.then(run, ...begun(ask), chicken.part, salmon.part, isDone),
        Story.then(dayAt(tuesday), chicken.onDay, salmon.onDay),
        Story.then(shopping, ...bought),
        started,
        paid,
      );
    return Effect.andThen(buying('Milk', chicken.toBuy, salmon.toBuy), buying('rice'));
  });

  it.effect('is not asked for when its days are full, and costs nothing', () => {
    const ask = weekOf(dinner);
    const buffet = MealPlanned.make({ plan: { ...planOf({ title: 'Buffet', totalKcal: 5000 }), mealType: 'lunch' } });
    return story(
      ...known(),
      Story.given(dayAt(tuesday), buffet),
      Story.when(ask),
      Story.then(run, ...begun(ask), RunEnded.make({ outcome: 'full' })),
      started,
      givenBack,
    );
  });

  it.effect('keeps a moment open for the others when both are asked for', () => {
    const { answer, briefs } = weekFrom([]);
    const ask = weekOf(lunch, dinner);
    return storyWith({ week: answer })(
      ...known(),
      // Said to be skipped, and yet asked for: the dinner must not take its part too.
      Story.given(dayAt(tuesday), FastNoted.make({ mealType: 'lunch', fasted: true })),
      Story.when(ask),
      Story.then(run, ...begun(ask), isDone),
      started,
      paid,
      Story.view(KitchenRunSheet, run, () => {
        expect(briefs.at(-1)?.slots[1]?.target.kcal).toBe(Math.round(left() * 0.27));
      }),
    );
  });

  it.effect('keeps its meals when the answer starts over, and fills the others', () => {
    const ask = weekOf(lunch, dinner);
    const [chicken, salmon] = [planned(tuesday, 'lunch', 'Chicken'), planned(tuesday, 'dinner', 'Salmon')];
    return storyTold({
      week: [
        weekMeal({ slot: 0, title: 'Chicken' }),
        weekMeal({ slot: 0, title: 'Duck' }),
        weekMeal({ slot: 1, title: 'Salmon' }),
      ],
    })(
      ...known(),
      Story.when(ask),
      ...toldWeek('part'),
      Story.view(KitchenRunSheet, run, (sheet) => {
        expect(sheet.status).toBe('writing');
        expect(sheet.parts).toHaveLength(1);
      }),
      ...toldWeek('restarted'),
      ...toldWeek('part'),
      ...toldWeek('part'),
      ...toldWeek('unreadable'),
      Story.then(run, ...begun(ask), chicken.part, salmon.part, isDone),
      Story.then(dayAt(tuesday), chicken.onDay, salmon.onDay),
      Story.then(shopping, chicken.toBuy, salmon.toBuy),
      started,
      paid,
    );
  });

  it.effect('takes up where an attempt that died left it', () => {
    const { answer, briefs } = weekFrom([weekMeal({ slot: 0, title: 'Salmon' })]);
    const [chicken, salmon] = [planned(tuesday, 'lunch', 'Chicken'), planned(tuesday, 'dinner', 'Salmon')];
    const ask = weekOf(lunch, dinner);
    return storyWith({ week: answer })(
      ...known(),
      // It died before the first meal it wrote was on its day.
      Story.given(run, RunRestarted.make({ attempt: 1 }), chicken.part),
      Story.when(ask),
      Story.then(
        run,
        KitchenAsked.make({ wish: ask.wish, language: 'en' }),
        RunRestarted.make({ attempt: 2 }),
        salmon.part,
        isDone,
      ),
      Story.then(dayAt(tuesday), chicken.onDay, salmon.onDay),
      Story.then(shopping, chicken.toBuy, salmon.toBuy),
      started,
      paid,
      Story.view(KitchenRunSheet, run, () => {
        expect(briefs.at(-1)?.slots).toMatchObject([dinner]);
      }),
    );
  });
});

describe('a run', () => {
  const ask = AskKitchen.make({ run: runId, wish: { _tag: 'Batch', ...request }, language: 'en' });
  const dish = (at: number) => written({ _tag: 'Dish', recipe: dishes.recipes[at]! });

  it.effect('stopped before a word costs nothing, and nothing is written after', () =>
    storyTold({})(
      ...known(),
      Story.when(ask),
      Story.when(CancelRun.make({ run: runId })),
      Story.then(run, ...begun(ask), RunCancelled.make({ unread: true })),
      ...toldBatch('part'),
      Story.then(run),
      started,
      wasted,
      Story.when(CancelRun.make({ run: runId })),
      Story.then(run),
      Story.view(KitchenRunSheet, run, { status: 'cancelled' }),
    ),
  );

  it.effect('stopped once something was written stays paid for, and proposes nothing', () =>
    storyTold({})(
      ...known(),
      Story.when(ask),
      ...toldBatch('part'),
      Story.when(CancelRun.make({ run: runId })),
      Story.then(run, ...begun(ask), dish(0), RunCancelled.make({ unread: false })),
      ...toldBatch('done'),
      Story.then(run),
      started,
      paid,
    ),
  );

  it.effect('clears its dishes when the answer starts over', () =>
    storyTold({})(
      ...known(),
      Story.when(ask),
      ...toldBatch('part'),
      ...toldBatch('restarted'),
      Story.view(KitchenRunSheet, run, { status: 'writing', parts: [] }),
      ...toldBatch('unreadable'),
      Story.then(
        run,
        ...begun(ask),
        dish(0),
        RunRestarted.make({ attempt: 1 }),
        RunFailed.make({ reason: 'ai_unreadable' }),
      ),
      started,
      wasted,
    ),
  );

  it.effect('ends at its deadline when the model has gone quiet', () =>
    storyTold({})(
      ...known(),
      Story.when(ask),
      Story.advance('4 minutes'),
      Story.then(run, ...begun(ask)),
      Story.advance('1 minute'),
      Story.then(run, RunFailed.make({ reason: 'ai_overloaded' })),
      ...toldBatch('done'),
      Story.then(run),
      started,
      givenBack,
    ),
  );

  it.effect('gives the question back when the day’s free allowance is used up, and says so', () =>
    storyWith({ ideas: () => Stream.fail(AiFailure.make({ code: 'ai_used_up' })) })(
      ...known(),
      Story.when(ideasFor('dinner')),
      Story.then(run, ...begun(ideasFor('dinner')), RunFailed.make({ reason: 'ai_used_up' })),
      started,
      givenBack,
    ),
  );

  it.effect('is not paid for a third time once two attempts have died', () =>
    story(
      ...known(),
      Story.given(run, RunRestarted.make({ attempt: 2 })),
      Story.when(ask),
      Story.then(
        run,
        KitchenAsked.make({ wish: ask.wish, language: 'en' }),
        RunRestarted.make({ attempt: 3 }),
        RunFailed.make({ reason: 'ai_failed' }),
      ),
      started,
      givenBack,
    ),
  );

  it.effect('finds its own answer when only its end was lost', () => {
    const batch = { ...request, ...dishes, id: 'r-1', writtenBy: 'r-1', minutes: 90, boxes: [] };
    return story(
      ...known(),
      Story.given(run, RunRestarted.make({ attempt: 1 })),
      Story.given(cooking, BatchDrafted.make({ batch })),
      Story.when(ask),
      Story.then(run, KitchenAsked.make({ wish: ask.wish, language: 'en' }), RunRestarted.make({ attempt: 2 }), isDone),
      started,
      paid,
    );
  });

  it.effect('writes for its latest attempt alone, and is over for good', () =>
    story(
      Story.given(run, KitchenAsked.make({ wish: ask.wish, language: 'en' }), RunRestarted.make({ attempt: 2 })),
      Story.when(WritePart.make({ run: runId, attempt: 1, part: dish(0).part })),
      Story.when(RestartRun.make({ run: runId, attempt: 1 })),
      Story.when(EndRun.make({ run: runId, attempt: 1, outcome: 'done' })),
      Story.then(run),
      Story.when(EndRun.make({ run: runId, attempt: 2, outcome: 'done' })),
      Story.then(run, isDone),
      Story.when(RestartRun.make({ run: runId, attempt: 3 })),
      Story.then(run),
    ),
  );

  it.effect('is asked for once, and costs one of the questions to the coach', () => {
    const week = '2026-12-21';
    const spent = Arr.makeBy(FREE_QUESTIONS_PER_WEEK - 1, (at) => QuestionReserved.make({ runId: `q-${at}`, week }));
    const { answer } = ideasFrom([]);
    const first = ideasFor('dinner');
    const second = AskKitchen.make({ ...first, run: KitchenRunId.make('sam.r-2') });
    return storyWith({ ideas: answer })(
      ...known(),
      Story.given(account, ...spent),
      Story.when(first),
      Story.then(run, ...begun(first), isDone),
      Story.when(first, { commandId: 'again' }),
      Story.then(run),
      started,
      paid,
      Story.when(second),
      Story.rejected(QuotaExhausted.make({ resetsAt: Date.UTC(2026, 11, 28) })),
      Story.then(cooking),
      Story.given(account, PlanStarted.make({ product: 'yearly', paidUntil: null, saidAt: now })),
      Story.when(second),
      Story.then(KitchenRun.ref(second.run), ...begun(second), isDone),
      Story.then(cooking, KitchenRunStarted.make({ run: second.run })),
      Story.then(account),
    );
  });

  it.effect('belongs to one person, under a whole name', () =>
    story(
      asAlex,
      Story.when(ask),
      Story.rejected(NotYours.make()),
      Story.when(CancelRun.make({ run: runId })),
      Story.rejected(NotYours.make()),
      asSam,
      ...Arr.flatMap(['sam', 'sam.', `sam.${Str.repeat('x', 65)}`], (id) => [
        Story.when(AskKitchen.make({ ...ask, run: KitchenRunId.make(id) })),
        Story.rejected(NotYours.make()),
      ]),
    ),
  );

  it('accepts no box before the cooking day', () => {
    const early = { ...request, slots: [{ date: '2026-12-20', mealType: 'lunch' }, ...request.slots] } as const;
    expect(() => AskKitchen.make({ ...ask, wish: { _tag: 'Batch', ...request } })).not.toThrow();
    expect(() => AskKitchen.make({ ...ask, wish: { _tag: 'Batch', ...early } })).toThrow();
  });
});
