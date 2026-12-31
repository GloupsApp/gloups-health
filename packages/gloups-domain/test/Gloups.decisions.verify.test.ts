import * as Domain from '@alchemy.run/domain';
import { expect, it } from '@effect/vitest';
import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';

import { Account } from '../src/Account/Account.aggregate.ts';
import { QuestionReserved } from '../src/Account/QuestionReserved.event.ts';
import { PlanStarted } from '../src/Account/RecordStoreEvent.command.ts';
import { AnalysisReserved } from '../src/Account/ReserveAnalysis.command.ts';
import { CoachAsked } from '../src/Coach/AskCoach.command.ts';
import { AnswerBegan } from '../src/Coach/BeginAnswer.command.ts';
import { CoachTurn } from '../src/Coach/CoachTurn.aggregate.ts';
import { TurnAnswered } from '../src/Coach/FinishTurn.command.ts';
import { type Gesture, KeepCoachGesture, MealTouched } from '../src/Coach/KeepCoachGesture.command.ts';
import { KeepingCoachGesture } from '../src/Coach/KeepingCoachGesture.decision.ts';
import { NotePlate, PlateNoted } from '../src/Coach/NotePlate.command.ts';
import { NotingPlate } from '../src/Coach/NotingPlate.decision.ts';
import { coachMealId, plateMealId, plateReadingId, turnOf } from '../src/Coach/Turn.id.ts';
import { CurrentPerson } from '../src/CurrentPerson.context.ts';
import { Day } from '../src/Day/Day.aggregate.ts';
import { plateOf } from '../src/Day/Meal.ts';
import { runOf } from '../src/Day/Reading.ts';
import { AskingKitchen } from '../src/Kitchen/AskingKitchen.decision.ts';
import { AskKitchen, KitchenAsked, KitchenRunStarted } from '../src/Kitchen/AskKitchen.command.ts';
import { BatchConfirmed } from '../src/Kitchen/ConfirmBatch.command.ts';
import { Cooking } from '../src/Kitchen/Cooking.aggregate.ts';
import { BatchDrafted } from '../src/Kitchen/DraftBatch.command.ts';
import { RunEnded } from '../src/Kitchen/EndRun.command.ts';
import { KitchenRun } from '../src/Kitchen/KitchenRun.aggregate.ts';
import { KitchenRunId, questionOf } from '../src/Kitchen/KitchenRun.id.ts';
import { ShoppingItemsAdded } from '../src/Kitchen/StockUp.command.ts';
import { ShoppingList } from '../src/Kitchen/ShoppingList.aggregate.ts';
import { StartingOver } from '../src/Kitchen/StartingOver.decision.ts';
import { StartOver } from '../src/Kitchen/StartOver.command.ts';
import { MealType } from '../src/rules/meal.ts';
import { keepsTheRules } from './broken-steps.ts';
import { monday, noon, rice, sam, tuesday } from './Day.fixtures.ts';
import { heldDay, type HeldDay, historyOf } from './held-day.ts';
import { request, session } from './Kitchen.fixtures.ts';

/*
 * The decisions of the kitchen and of the coach that the prover cannot follow,
 * searched like those of `Day.decisions.verify.test.ts`.
 */

/** What they read, with nothing that would react to it. */
class Deciding extends Domain.Model('Deciding', {
  aggregates: [Account, Day, CoachTurn, ShoppingList, Cooking, KitchenRun],
  decisions: [AskingKitchen, StartingOver, KeepingCoachGesture, NotingPlate],
}) {}

const inMemory = Deciding.layer(Layer.empty).pipe(Layer.provide(Domain.InMemory));

const asSam = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  effect.pipe(Effect.provideService(CurrentPerson, { personId: sam }), Effect.provide(inMemory));

const runs = { arbitrary: { runs: 3_000 } };
const upToThree = Schema.isMaxLength(3);
const held = { commandId: 'held' };
const oneByOne = { concurrency: 1 } as const;

const holdDay = Effect.fn('holdDay')(function* (id: typeof monday, day: HeldDay) {
  yield* (yield* Day).import(id, historyOf(day), held);
});

/** Whether they pay, and how much of the week and the day is used. The test clock starts on a Thursday of 1970. */
const Used = Schema.Struct({
  paid: Schema.Boolean,
  runs: Schema.Array(Schema.Literals(['this', 'a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'])),
});

const holdAccount = Effect.fn('holdAccount')(function* (
  { paid, runs: used }: typeof Used.Type,
  /** What the run of the command is counted under. */
  { analysis, question }: { readonly analysis?: string; readonly question?: string },
) {
  const names = Arr.dedupe(used);
  const named = (own: string | undefined) => Arr.map(names, (name) => (name === 'this' ? (own ?? name) : name));
  yield* (yield* Account).import(
    sam,
    [
      ...(paid ? [PlanStarted.make({ product: 'a-plan', paidUntil: null, saidAt: 0 })] : []),
      ...Arr.map(named(analysis), (runId) => AnalysisReserved.make({ runId, on: '1970-01-01' })),
      ...Arr.map(named(question), (runId) => QuestionReserved.make({ runId, week: '1969-12-29' })),
    ],
    held,
  );
});

const turn = turnOf(sam, 'one');
/** The meals the coach names after the turn, and one of the person's. */
const coachMeals = [coachMealId(turn, 0), coachMealId(turn, 1), plateMealId(turn), 'm-1'] as const;
const CoachMealId = Schema.Literals(coachMeals);
const CoachDay = heldDay(coachMeals);

const asked = CoachAsked.make({ message: 'What now?', language: 'en' });
const Call = Schema.Literals(['c-1', 'c-2', 'c-3']);
const read = { title: 'Rice', mealType: 'lunch', spread: 0.1, items: [rice] } as const;

it.effect.prop(
  'a gesture of the coach keeps the rules of the day and of its turn',
  {
    day: CoachDay,
    state: Schema.Literals(['New', 'Open', 'Closed']),
    began: Schema.Literals([1, 2]),
    attempt: Schema.Literals([1, 2]),
    touched: Schema.Array(Call).check(upToThree),
    callId: Call,
    gesture: Schema.Literals(['Log', 'Fix', 'Remove']),
    mealId: CoachMealId,
    isChanged: Schema.Boolean,
  },
  ({ attempt, isChanged, began, callId, day, gesture, mealId, state, touched }) =>
    Effect.gen(function* () {
      const days = yield* Day;
      const turns = yield* CoachTurn;
      const keeping = yield* KeepingCoachGesture;
      yield* holdDay(monday, day);
      const meal = { id: 'm-1', title: 'Rice', totalKcal: 180, action: 'fixed' } as const;
      const open = [
        asked,
        AnswerBegan.make({ attempt: began }),
        ...Arr.map(Arr.dedupe(touched), (made) => MealTouched.make({ callId: made, meal })),
      ];
      const closed = TurnAnswered.make({ text: 'Rice.', lever: null, plate: null, unspent: [] });
      const histories = { New: [], Open: open, Closed: [...open, closed] };
      yield* turns.import(turn, histories[state], held);

      // What the model read is what is there, or a meal changed since.
      const { meals } = yield* days.get(monday);
      const corrects = Option.match(Arr.findFirst(meals, ({ id }) => id === mealId && !isChanged), {
        onNone: () => ({ title: 'Changed', mealType: 'lunch' as const, items: [] }),
        onSome: plateOf,
      });
      const gestures: Record<typeof gesture, Gesture> = {
        Log: { _tag: 'Log', ...read, eatenAt: noon, scale: null, model: 'a-model' },
        Fix: { _tag: 'Fix', ...read, mealId, words: 'only rice', corrects },
        Remove: { _tag: 'Remove', mealId },
      };
      const command = KeepCoachGesture.make({ turn, attempt, callId, day: monday, gesture: gestures[gesture] });
      const look = Effect.all({ turn: turns.get(turn), day: days.get(monday) }, oneByOne);
      yield* keepsTheRules(KeepingCoachGesture, { command, look, send: keeping.send });
    }).pipe(asSam),
  runs,
);

const Shown = Schema.Literals(['monday', 'tuesday']);
const dayNamed = { monday, tuesday } as const;

it.effect.prop(
  "noting the coach's plate keeps the rules of the days, of its turn and of the account",
  {
    onMonday: CoachDay,
    onTuesday: CoachDay,
    account: Used,
    state: Schema.Literals(['New', 'Open', 'Closed']),
    hasPlate: Schema.Boolean,
    noted: Schema.Array(Shown).check(upToThree),
    day: Shown,
    shown: Schema.NullOr(Shown),
  },
  ({ account, day, hasPlate, noted, onMonday, onTuesday, shown, state }) =>
    Effect.gen(function* () {
      const accounts = yield* Account;
      const days = yield* Day;
      const turns = yield* CoachTurn;
      const noting = yield* NotingPlate;
      yield* holdDay(monday, onMonday);
      yield* holdDay(tuesday, onTuesday);
      const readingId = plateReadingId(turn, noted.length);
      yield* holdAccount(account, { analysis: runOf({ day: dayNamed[day], readingId }) });
      const plate = {
        title: 'Your lunch',
        items: [{ name: 'rice', quantity: '180 g' }],
        totalKcal: 230,
        proteinG: 5,
      };
      const answered = TurnAnswered.make({ text: 'Rice.', lever: null, plate: hasPlate ? plate : null, unspent: [] });
      const notings = Arr.map(noted, (on) => PlateNoted.make({ mealId: plateMealId(turn), day: dayNamed[on] }));
      const histories = { New: [], Open: [asked], Closed: [asked, answered, ...notings] };
      yield* turns.import(turn, histories[state], held);

      const command = NotePlate.make({
        turn,
        day: dayNamed[day],
        shown: shown === null ? null : dayNamed[shown],
        eatenAt: noon,
        language: 'en',
      });
      const seen = Arr.dedupe(shown === null ? [dayNamed[day]] : [dayNamed[day], dayNamed[shown]]);
      const look = Effect.all(
        { turn: turns.get(turn), days: Effect.forEach(seen, (id) => days.get(id), oneByOne), account: accounts.get(sam) },
        oneByOne,
      );
      yield* keepsTheRules(NotingPlate, { command, look, send: noting.send });
    }).pipe(asSam),
  runs,
);

const run = KitchenRunId.make('sam.w-1');

const wishes = {
  Ideas: { _tag: 'Ideas', date: '2026-12-21', mealType: 'lunch' },
  Week: { _tag: 'Week', slots: [request.slots[0], request.slots[0], request.slots[1]] },
  Batch: { _tag: 'Batch', ...request },
} as const;

it.effect.prop(
  'asking for meals to come keeps the rules of the run, of the cooking and of the account',
  {
    account: Used,
    state: Schema.Literals(['unasked', 'writing', 'done']),
    drafted: Schema.NullOr(Schema.Literals(['b-1', 'b-2'])),
    wish: Schema.Union([
      Schema.Literals(['Ideas', 'Week', 'Batch']),
      Schema.TaggedStruct('Dish', { batchId: Schema.Literals(['b-1', 'b-2']), index: Schema.Literals([0, 1, 2]) }),
    ]),
  },
  ({ account, drafted, state, wish }) =>
    Effect.gen(function* () {
      const accounts = yield* Account;
      const cookings = yield* Cooking;
      const kitchenRuns = yield* KitchenRun;
      const asking = yield* AskingKitchen;
      yield* holdAccount(account, { question: questionOf(run) });
      yield* cookings.import(
        sam,
        [
          ...(state === 'unasked' ? [] : [KitchenRunStarted.make({ run })]),
          ...(drafted === null ? [] : [BatchDrafted.make({ batch: session(drafted) })]),
        ],
        held,
      );
      const begun = KitchenAsked.make({ wish: wishes.Ideas, language: 'en' });
      const histories = { unasked: [], writing: [begun], done: [begun, RunEnded.make({ outcome: 'done' })] };
      yield* kitchenRuns.import(run, histories[state], held);

      const command = AskKitchen.make({ run, wish: typeof wish === 'string' ? wishes[wish] : wish, language: 'en' });
      const look = Effect.all(
        { run: kitchenRuns.get(run), cooking: cookings.get(sam), account: accounts.get(sam) },
        oneByOne,
      );
      yield* keepsTheRules(AskingKitchen, { command, look, send: asking.send });
    }).pipe(asSam),
  runs,
);

/** What a line is bought for: a planned meal, a session, or nothing said. */
const Bought = Schema.Struct({
  plannedFor: Schema.NullOr(Schema.Struct({ date: Schema.Literals(['2026-12-21', '2026-12-22']), mealType: MealType })),
  batchId: Schema.NullOr(Schema.Literals(['b-1', 'b-2'])),
  checked: Schema.Boolean,
});
const PlannedDay = heldDay(['m-1', 'm-2', 'm-3']);

it.effect.prop(
  'starting over keeps the rules of the days, of the list and of the cooking, and leaves nothing to eat',
  {
    onMonday: PlannedDay,
    onTuesday: PlannedDay,
    bought: Schema.Array(Bought).check(upToThree),
    confirmed: Schema.NullOr(Schema.Literals(['b-1', 'b-2'])),
    from: Schema.Array(Shown).check(Schema.isMinLength(1), upToThree),
  },
  ({ bought, confirmed, from, onMonday, onTuesday }) =>
    Effect.gen(function* () {
      const cookings = yield* Cooking;
      const days = yield* Day;
      const lists = yield* ShoppingList;
      const startingOver = yield* StartingOver;
      yield* holdDay(monday, onMonday);
      yield* holdDay(tuesday, onTuesday);
      const items = Arr.map(bought, ({ plannedFor, ...line }, at) => ({
        id: `i-${at}`,
        name: 'Rice',
        quantity: null,
        alternative: null,
        usedFor: null,
        weekId: null,
        plannedFor: plannedFor === null ? null : { ...plannedFor, title: 'Lentils' },
        ...line,
      }));
      yield* lists.import(sam, [ShoppingItemsAdded.make({ items })], held);
      const batch = confirmed === null ? [] : [BatchConfirmed.make({ batch: session(confirmed), language: 'en' })];
      yield* cookings.import(sam, batch, held);

      const command = StartOver.make({ person: sam, days: Arr.map(from, (name) => dayNamed[name]) });
      const each = Arr.dedupe(command.days);
      const look = Effect.all(
        {
          days: Effect.forEach(each, (id) => days.get(id), oneByOne),
          shopping: lists.get(sam),
          cooking: cookings.get(sam),
        },
        oneByOne,
      );
      const { after } = yield* keepsTheRules(StartingOver, { command, look, send: startingOver.send });
      const left = Arr.flatMap(after.days, ({ plans }) => Arr.filter(plans, ({ doneMealId }) => doneMealId === null));
      expect(left).toEqual([]);
    }).pipe(asSam),
  runs,
);
