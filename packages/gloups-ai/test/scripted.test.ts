import { describe, expect, it } from 'bun:test';
import { BatchAnswer } from '@gloups/domain/Ai/BatchAnswer';
import { CoachActions, type CoachMeal } from '@gloups/domain/Ai/CoachActions';
import { type CoachEvent, CoachVoice } from '@gloups/domain/Ai/CoachVoice';
import { Estimation, EstimationItem } from '@gloups/domain/Ai/Estimation';
import { MacroWriter, type ProductLabel } from '@gloups/domain/Ai/MacroWriter';
import { MealIdeas, WeekAnswer } from '@gloups/domain/Ai/MealIdea';
import { MealReader, type PhotoRequest } from '@gloups/domain/Ai/MealReader';
import { type BatchBrief, PlanWriter } from '@gloups/domain/Ai/PlanWriter';
import { TipAnswer } from '@gloups/domain/Ai/TipAnswer';
import { TipWriter } from '@gloups/domain/Ai/TipWriter';
import type { Written } from '@gloups/domain/Ai/Written';
import { foodOf } from '@gloups/domain/Reading/food-of';
import { momentTargets } from '@gloups/domain/rules/batch';
import { DEFAULT_KITCHEN } from '@gloups/domain/rules/kitchen';
import { Array as Arr, ConfigProvider, Context, Effect, Fiber, Layer, Option, Schema, type Scope, Stream, String as Str } from 'effect';
import { TestClock } from 'effect/testing';

import { AiScripted } from '../src/scripted.ts';
import { inputOf, journal } from './coach/coach.ts';
import { requestOf } from './coach/request.ts';
import { sam, scoped } from './engine/engine.ts';
import type { ActionResult } from './golden/golden.ts';

/** The ports, told how to answer. */
const ports = (...[script]: [script?: string]) => {
  const env: Record<string, string> = script === undefined ? {} : { GLOUPS_AI_SCRIPT: script };
  return Layer.build(AiScripted).pipe(
    Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromEnv({ env })),
    Effect.map((built) => ({
      coach: Context.get(built, CoachVoice),
      macros: Context.get(built, MacroWriter),
      meals: Context.get(built, MealReader),
      plans: Context.get(built, PlanWriter),
      tips: Context.get(built, TipWriter),
    })),
  );
};

/** What an answer comes to, however long it takes. */
const inTime = Effect.fnUntraced(function* <A, E, R>(answer: Effect.Effect<A, E, R>) {
  const asked = yield* Effect.forkScoped(answer);
  yield* TestClock.adjust('5 minutes');
  return yield* Fiber.join(asked);
});

const check = <E>(name: string, test: Effect.Effect<void, E, TestClock.TestClock | Scope.Scope>) =>
  it(name, () => test.pipe(Effect.provide(TestClock.layer()), Effect.orDie, scoped));

const languages = ['fr', 'en'] as const;
/** Half past twelve in Paris. */
const now = Date.UTC(2026, 10, 18, 11, 30);
const record = { timeZone: 'Europe/Paris', corrections: [], meals: [], fixes: [] };
const told = { ...sam, text: 'poulet riz', eatenAt: now, record };
const photo: PhotoRequest = { ...sam, eatenAt: now, image: new Uint8Array([255, 216]), mediaType: 'image/jpeg', record };

describe('a plate', () => {
  for (const language of languages) {
    check(
      `is one the prompt allows, in ${language}, food by food on a photo`,
      Effect.gen(function* () {
        const { meals } = yield* ports();
        const { estimation, model } = yield* inTime(meals.text({ ...told, language }));
        expect(Schema.is(Estimation)(estimation)).toBe(true);
        expect({ mealType: estimation.mealType, model, notFood: estimation.notFood, scale: estimation.scale }).toEqual({
          mealType: 'lunch',
          model: 'scripted',
          notFood: false,
          scale: '',
        });

        const written = yield* meals.photo({ ...photo, language }).pipe(Stream.runCollect, inTime);
        const foods = Arr.flatMap(written, (one) => (one._tag === 'Part' ? [one.part] : []));
        const last = Arr.last(written).pipe(Option.getOrThrow);
        expect(last).toMatchObject({ _tag: 'Done', value: { items: foods } });
        expect(last._tag === 'Done' && Schema.is(Estimation)(last.value) && last.value.scale !== '').toBe(true);
      }),
    );
  }

  check(
    'comes at the pace of a model, and eight times slower when asked',
    Effect.gen(function* () {
      const normal = yield* ports();
      const slow = yield* ports('slow');
      const seen = { normal: 0, slow: 0 };
      yield* normal.meals.photo(photo).pipe(Stream.runForEach(() => Effect.sync(() => (seen.normal += 1))), Effect.forkScoped);
      yield* slow.meals.photo(photo).pipe(Stream.runForEach(() => Effect.sync(() => (seen.slow += 1))), Effect.forkScoped);
      yield* TestClock.adjust('2199 millis');
      expect(seen).toEqual({ normal: 0, slow: 0 });
      yield* TestClock.adjust('1 millis');
      expect(seen).toEqual({ normal: 1, slow: 0 });
      yield* TestClock.adjust('10 seconds');
      expect(seen).toEqual({ normal: 5, slow: 0 });
      yield* TestClock.adjust('5400 millis');
      expect(seen).toEqual({ normal: 5, slow: 1 });
    }),
  );

  check(
    'corrected keeps its foods and halves them',
    Effect.gen(function* () {
      const { meals } = yield* ports();
      const { estimation: previous } = yield* inTime(meals.text(told));
      const correction = { ...sam, correction: 'moitié', eatenAt: now, previous, timeZone: 'Europe/Paris' };
      const { estimation } = yield* inTime(meals.correction(correction));
      expect(Schema.is(Estimation)(estimation)).toBe(true);
      expect(estimation.title).toBe(previous.title);
      expect(estimation.items[0]).toMatchObject({ name: 'Poulet rôti', quantity: 75, grams: 75, kcal: 123, proteinG: 20.5 });
      expect(estimation.items).toHaveLength(previous.items.length);
    }),
  );

  check(
    'takes one more food, with nothing left to settle',
    Effect.gen(function* () {
      const { meals } = yield* ports();
      const foods = yield* inTime(meals.foods(told));
      const [added] = Option.getOrThrow(foods);
      expect(added).toMatchObject({ name: 'Poulet rôti', hidden: false, portion: { quantity: 150, kcal: 245 } });
      const remembered = yield* meals.remembered(told);
      expect(remembered).toEqual(Option.none());
    }),
  );

  check(
    'is no food when told so, and no food is shown before',
    Effect.gen(function* () {
      const { meals } = yield* ports('no-food');
      const { estimation } = yield* inTime(meals.text(told));
      const foods = yield* inTime(meals.foods(told));
      const written = yield* meals.photo(photo).pipe(Stream.runCollect, inTime);
      const correction = { ...sam, correction: 'x', eatenAt: now, previous: estimation, timeZone: 'Europe/Paris' };
      const corrected = yield* inTime(meals.correction(correction));
      expect([estimation.notFood, corrected.estimation.notFood]).toEqual([true, true]);
      expect(foods).toEqual(Option.none());
      expect(written).toMatchObject([{ _tag: 'Done', value: { notFood: true } }]);
    }),
  );
});

const target = { remainingKcal: 900, kcal: 560, proteinG: 38, carbG: 60, fatG: 18, fiberG: 9 };
const brief = { ...sam, kitchen: DEFAULT_KITCHEN, recentTitles: [] };
const days = ['2026-11-19', '2026-11-20', '2026-11-21', '2026-11-22', '2026-11-23'];
const slots = Arr.flatMap(days, (date) =>
  Arr.map(['lunch', 'dinner'] as const, (mealType) => ({ date, mealType, target })),
);
const moments = momentTargets({
  slots: [...slots, { date: '2026-11-20', mealType: 'snack' }],
  cookDate: '2026-11-19',
  budget: { baseKcal: 2000, proteinG: 120, carbG: 220, fatG: 65, fiberG: 30 },
  skipped: [],
});
const session: BatchBrief = { ...brief, cookDate: '2026-11-19', inBox: false, minutes: 180, moments, people: 1 };

const wholeOf = Effect.fnUntraced(function* <Part, Whole, E>(
  answer: Stream.Stream<Written<Part, Whole>, E>,
) {
  const written = yield* answer.pipe(Stream.runCollect, inTime);
  const parts = Arr.flatMap(written, (one) => (one._tag === 'Part' ? [one.part] : []));
  const last = Arr.last(written).pipe(Option.getOrThrow);
  if (last._tag !== 'Done') return yield* Effect.die('No whole answer');
  return { parts, value: last.value };
});

describe('meals to come', () => {
  for (const language of languages) {
    check(
      `are ones the prompts allow, in ${language}, and fit what was asked`,
      Effect.gen(function* () {
        const { plans } = yield* ports();
        const [slot] = slots;
        const ideas = yield* wholeOf(plans.ideas({ ...brief, ...Option.getOrThrow(Option.fromUndefinedOr(slot)), language }));
        expect(ideas.parts).toEqual([...ideas.value]);
        expect(Schema.is(MealIdeas)({ ideas: ideas.value })).toBe(true);
        expect(new Set(Arr.map(ideas.value, ({ title }) => title)).size).toBe(3);
        expect(Arr.map(ideas.value, ({ totalKcal }) => totalKcal)).toEqual([560, 560, 560]);

        const week = yield* wholeOf(plans.week({ ...brief, language, slots }));
        expect(week.parts).toEqual([...week.value]);
        expect(Schema.is(WeekAnswer)({ meals: week.value })).toBe(true);
        expect(Arr.map(week.value, ({ slot: place }) => place)).toEqual(Arr.makeBy(slots.length, (place) => place));

        const batch = yield* wholeOf(plans.batch({ ...session, language }));
        expect(batch.parts).toEqual([...batch.value.recipes]);
        expect(Schema.is(BatchAnswer)(batch.value)).toBe(true);
        expect(Arr.map(batch.value.recipes, ({ mealType, portions }) => ({ mealType, portions }))).toEqual([
          { mealType: 'lunch', portions: 3 },
          { mealType: 'lunch', portions: 2 },
          { mealType: 'dinner', portions: 3 },
          { mealType: 'dinner', portions: 2 },
          { mealType: 'snack', portions: 1 },
        ]);
      }),
    );
  }

  check(
    'are other dishes than those just served',
    Effect.gen(function* () {
      const { plans } = yield* ports();
      const first = yield* wholeOf(plans.week({ ...brief, slots: Arr.take(slots, 2) }));
      const recentTitles = Arr.map(first.value, ({ title }) => title);
      const second = yield* wholeOf(plans.week({ ...brief, recentTitles, slots: Arr.take(slots, 2) }));
      expect(Arr.intersection(recentTitles, Arr.map(second.value, ({ title }) => title))).toEqual([]);
    }),
  );

  check(
    'bring nothing once the day is over its budget',
    Effect.gen(function* () {
      const { plans } = yield* ports();
      const over = { remainingKcal: -200, kcal: -200, proteinG: -3, carbG: -20, fatG: -4, fiberG: -1 };
      const { value } = yield* wholeOf(plans.week({ ...brief, slots: [{ date: '2026-11-19', mealType: 'dinner', target: over }] }));
      expect(value).toMatchObject([{ totalKcal: 0, proteinG: 0, carbG: 0, fatG: 0, fiberG: 0 }]);
    }),
  );

  check(
    'give a session one dish for another, of the same boxes',
    Effect.gen(function* () {
      const { plans } = yield* ports();
      const { value: plan } = yield* wholeOf(plans.batch(session));
      const { value } = yield* wholeOf(plans.batch({ ...session, swap: { index: 1, plan } }));
      const old = plan.recipes[1];
      expect(value.recipes).toHaveLength(1);
      expect(value.recipes[0]).toMatchObject({ mealType: old?.mealType, portions: old?.portions, totalKcal: old?.totalKcal });
      expect(Arr.map(plan.recipes, ({ title }) => title)).not.toContain(value.recipes[0]?.title);
      expect(Schema.is(BatchAnswer)(value)).toBe(true);
    }),
  );
});

const meal: CoachMeal = { id: 'm1', title: 'Une pomme', totalKcal: 52, action: 'logged' };

/** What the coach says and does of a question. */
const asking = Effect.fnUntraced(function* (input: {
  readonly question: string;
  readonly result?: ActionResult;
  readonly script?: string;
}) {
  const { question, result, script } = input;
  const { coach } = yield* ports(script);
  const { actions, asked } = journal(result === undefined ? [] : [result]);
  const request = yield* Effect.flatMap(inputOf('coach-bare'), requestOf);
  const events: CoachEvent[] = [];
  const end = yield* coach.answer({ ...request, question }).pipe(
    Stream.runForEach((event) => Effect.sync(() => void events.push(event))),
    Effect.provideService(CoachActions, actions),
    Effect.result,
    inTime,
  );
  const words = Arr.join(Arr.flatMap(events, (event) => (event._tag === 'Wrote' ? [event.text] : [])), '');
  return { asked: Arr.map(asked, ({ action }) => action), end, events, last: Arr.last(events).pipe(Option.getOrThrow), words };
});

describe('the coach', () => {
  const scenes = [
    { action: 'logMeal', question: "J'ai mangé une pomme", result: { meal }, tool: 'log_meal' },
    { action: 'fixMeal', question: 'En fait, deux pommes', result: { meal }, tool: 'fix_meal' },
    { action: 'removeMeal', question: 'Supprime ce repas', result: { meal }, tool: 'remove_meal' },
    { action: 'readDays', question: 'Et ma semaine ?', result: { days: [] }, tool: 'read_days' },
    { action: 'readWeights', question: 'Mon poids bouge ?', result: { weighIns: [] }, tool: 'read_weights' },
    { action: 'setLever', question: 'Un défi pour moi ?', tool: 'set_lever' },
    { question: "Une idée d'assiette ?", tool: 'show_plate' },
  ] as const;
  for (const { question, tool, ...scene } of scenes) {
    check(
      `shows ${tool} at work, then says the whole answer it wrote`,
      Effect.gen(function* () {
        const { asked, events, last, words } = yield* asking({ question, ...('result' in scene ? { result: scene.result } : {}) });
        expect(events[0]).toEqual({ _tag: 'Working', tool });
        expect(asked).toEqual('action' in scene ? [scene.action] : []);
        expect(last).toMatchObject({ _tag: 'Answered', text: words });
        expect(words.length).toBeGreaterThan(0);
        expect(last._tag === 'Answered' && [last.meals.length, last.lever !== null, last.plate !== null]).toEqual([
          Str.endsWith('_meal')(tool) ? 1 : 0,
          tool === 'set_lever',
          tool === 'show_plate',
        ]);
      }),
    );
  }

  check(
    'says so when a gesture was not made',
    Effect.gen(function* () {
      const { last } = yield* asking({ question: 'Note une pomme', result: { refused: 'no_food' } });
      expect(last).toMatchObject({ _tag: 'Answered', meals: [], text: "Je n'ai pas réussi à aller au bout, reformule ?" });
    }),
  );

  check(
    'breaks after its first words when told to',
    Effect.gen(function* () {
      const { end, events } = yield* asking({ question: 'Et moi ?', result: { days: [] }, script: 'failing' });
      expect(Arr.map(events, ({ _tag }) => _tag)).toEqual(['Working', 'Wrote']);
      expect(end).toMatchObject({ _tag: 'Failure', failure: { code: 'ai_overloaded' } });
    }),
  );
});

const label: ProductLabel = {
  name: 'Pain',
  brand: null,
  kcalPer100: 250,
  proteinPer100: 9,
  carbPer100: 45,
  fatPer100: 3,
  fiberPer100: 0,
  ingredients: null,
};

describe('what is said on the side', () => {
  check(
    'are tips on the lines there are',
    Effect.gen(function* () {
      const { meals, tips } = yield* ports();
      const { estimation } = yield* inTime(meals.text(told));
      const lines = Arr.map(estimation.items, foodOf);
      const { situation } = yield* Effect.flatMap(inputOf('coach-bare'), requestOf);
      const asked = { ...sam, day: situation.day, goal: 'lose', title: 'Poulet', totalKcal: 656 } as const;
      const found = yield* inTime(tips.write({ ...asked, lines }));
      expect(Schema.is(TipAnswer)({ tips: found })).toBe(true);
      expect(found).toMatchObject([
        { kind: 'resize', line: 1, quantity: 75 },
        { kind: 'swap', line: 3, name: 'Sauce au yaourt' },
      ]);
      const nothing = yield* inTime(tips.write({ ...asked, lines: [] }));
      expect(nothing).toEqual([]);
      const failing = yield* ports('failing');
      const failed = yield* inTime(failing.tips.write({ ...asked, lines }));
      expect(failed).toEqual([]);
    }),
  );

  check(
    'are the macros a label left out, and none when they come late or not at all',
    Effect.gen(function* () {
      const found: unknown[] = [];
      for (const script of ['normal', 'slow', 'failing']) {
        const { macros } = yield* ports(script);
        const filled = yield* inTime(macros.complete(label, ['fibres']));
        found.push(filled);
      }
      expect(found).toEqual([
        Option.some({ proteinG: 9, carbG: 45, fatG: 3, fiberG: 4 }),
        Option.none(),
        Option.none(),
      ]);
    }),
  );
});

describe('a provider that is down', () => {
  check(
    'gives one food, one dish, then the failure',
    Effect.gen(function* () {
      const { meals, plans } = yield* ports('failing');
      const seen: string[] = [];
      const until = <A extends { readonly _tag: string }, E>(answer: Stream.Stream<A, E>) =>
        answer.pipe(Stream.runForEach(({ _tag }) => Effect.sync(() => void seen.push(_tag))), Effect.flip, inTime);
      const codes = [
        yield* until(meals.photo(photo)),
        yield* until(plans.batch(session)),
        yield* meals.text(told).pipe(Effect.flip, inTime),
        yield* meals.foods(told).pipe(Effect.flip, inTime),
      ];
      expect(seen).toEqual(['Part', 'Part']);
      expect(Arr.map(codes, ({ code }) => code)).toEqual(Arr.makeBy(4, () => 'ai_overloaded'));
    }),
  );

  check(
    'is one of the ways it may be told to answer, and no other name is taken',
    Effect.gen(function* () {
      const refused = yield* Effect.exit(ports('fast'));
      expect(refused._tag).toBe('Failure');
    }),
  );
});

describe('a food it invents', () => {
  check(
    'adds up',
    Effect.gen(function* () {
      const { meals } = yield* ports();
      const { estimation } = yield* inTime(meals.text(told));
      for (const { alcoholG, carbG, fatG, fiberG, kcal, proteinG } of estimation.items) {
        const worked = 4 * proteinG + 4 * carbG + 9 * fatG + 2 * fiberG + 7 * alcoholG;
        expect(Math.abs(worked - kcal)).toBeLessThan(15);
      }
      expect(Schema.is(Schema.Array(EstimationItem))(estimation.items)).toBe(true);
    }),
  );
});
