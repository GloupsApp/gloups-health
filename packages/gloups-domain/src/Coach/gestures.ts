import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';
import * as Order from 'effect/Order';
import * as Struct from 'effect/Struct';

import { Account } from '../Account/Account.aggregate.ts';
import { ReturnAllowance } from '../Account/ReturnAllowance.command.ts';
import { ActionRefused, CoachActions, type CoachMeal } from '../Ai/CoachActions.ts';
import type { Estimated, EstimationItem } from '../Ai/Estimation.ts';
import type { AiFailure } from '../Ai/Failure.ts';
import { MealReader } from '../Ai/MealReader.ts';
import { dayOf } from '../Day/Day.id.ts';
import type { DayMeal } from '../Day/Meal.ts';
import { personalRecord } from '../Journal/personal-record.ts';
import { PhotoStore } from '../PhotoStore.external.ts';
import { DAY_MS, dayKey, mondayOf } from '../rules/calendar.ts';
import type { Language } from '../rules/language.ts';
import { type Food, toEstimation } from '../rules/meal.ts';
import { progressDays } from '../rules/progress-report.ts';
import { placeInSlot } from '../rules/slot.ts';
import { CoachTurn } from './CoachTurn.aggregate.ts';
import { gestureRunOf } from './CoachTurn.state.ts';
import type { CoachJournal } from './CoachJournal.ts';
import { eatenAt } from './eaten-at.ts';
import { type Gesture, KeepCoachGesture } from './KeepCoachGesture.command.ts';
import { KeepingCoachGesture } from './KeepingCoachGesture.decision.ts';
import { ReserveCoachAnalysis } from './ReserveCoachAnalysis.command.ts';
import { ReservingCoachAnalysis } from './ReservingCoachAnalysis.decision.ts';
import { SetLever } from './SetLever.command.ts';
import { SettingLever } from './SettingLever.decision.ts';
import { weighInsSince } from './situation.ts';
import type { TurnId } from './Turn.id.ts';
import type { TurnClosed } from './TurnClosed.rejection.ts';

/** The run that makes the gestures: a turn, on its owner's journal, in their language. */
interface Run {
  readonly journal: CoachJournal;
  readonly turn: TurnId;
  readonly attempt: number;
  readonly language: Language;
}

/** A food as the model wrote it, as a meal holds it: what it matched in the food table served its figures. */
function foodOf({ alternatives, confidence, hidden, name, ...measured }: EstimationItem): Food {
  return { name, hidden, confidence, alternatives, portion: Struct.omit(measured, ['ciqualCode']) };
}

const latestEaten = Order.mapInput(Order.Number, ({ meal }: { readonly meal: DayMeal }) => meal.eatenAt);

/** The turn is over, so this gesture is not made and is told to nobody: the run is about to be stopped. */
const stopped = <A, E, R>(gesture: Effect.Effect<A, E | TurnClosed, R>) =>
  gesture.pipe(Effect.catchTag('TurnClosed', () => Effect.never));

/** What the coach does to the journal and reads of it, for one run of a turn. */
export const makeGestures = Effect.gen(function* () {
  const accounts = yield* Account;
  const turns = yield* CoachTurn;
  const reserving = yield* ReservingCoachAnalysis;
  const keeping = yield* KeepingCoachGesture;
  const levers = yield* SettingLever;
  const reader = yield* MealReader;
  const photos = yield* PhotoStore;

  return Effect.fn('CoachGestures.of')(function* ({ attempt, journal, language, turn }: Run) {
    // The port asks for nothing: what reading a photo needs of the host is there for the whole run.
    const host = yield* Effect.context<Effect.Services<ReturnType<typeof photos.read>>>();
    const { now, person } = journal;
    /** Named after the run: a later one reads its meals anew, and never sends another input under this name. */
    const named = (callId: string, step: string) => ({ commandId: `${turn}:${attempt}:${callId}:${step}` });

    /** Has the model read something, paid for with an analysis that is given back when nothing comes of it. */
    const paidFor = Effect.fnUntraced(function* (callId: string, reading: Effect.Effect<Estimated, AiFailure>) {
      yield* reserving.send(ReserveCoachAnalysis.make({ turn, attempt, callId }), named(callId, 'reserve')).pipe(
        Effect.catchTag('QuotaExhausted', () => ActionRefused.make({ reason: 'quota_exhausted' })),
        stopped,
      );
      return yield* reading.pipe(
        Effect.catchTag('AiFailure', () => ActionRefused.make({ reason: 'failed' })),
        Effect.filterOrFail(
          ({ estimation }) => !estimation.notFood,
          () => ActionRefused.make({ reason: 'no_food' }),
        ),
        Effect.tapError(() => giveBack(callId)),
      );
    });
    const giveBack = (callId: string) =>
      accounts
        .send(ReturnAllowance.make({ person, runId: gestureRunOf({ turn, callId }) }), named(callId, 'return'))
        .pipe(Effect.orDie);

    /** Makes the gesture, once, and answers what the turn holds of it. */
    const keep = Effect.fnUntraced(function* (callId: string, date: string, gesture: Gesture) {
      yield* keeping
        .send(
          KeepCoachGesture.make({ turn, attempt, callId, day: dayOf(person, date), gesture }),
          named(callId, 'keep'),
        )
        .pipe(
          Effect.catchTag('MealNotFound', () =>
            giveBack(callId).pipe(Effect.andThen(ActionRefused.make({ reason: 'meal_not_found' }))),
          ),
          stopped,
        );
      const made = yield* gestureMade(callId);
      return made === null ? yield* Effect.never : made;
    });
    const gestureMade = Effect.fnUntraced(function* (callId: string) {
      const state = yield* turns.get(CoachTurn.ref(turn));
      if (state._tag !== 'Open') return null;
      const made = Arr.findFirst(state.touched, (one) => one.callId === callId);
      return Option.match(made, { onNone: () => null, onSome: ({ meal }): CoachMeal => meal });
    });

    /** The meal the person means, and its day. Without a name, the one eaten last. */
    const target = Effect.fnUntraced(function* (mealId: string | undefined) {
      const { today } = yield* journal.body;
      const { meals } = yield* journal.habits;
      const listed = mealId === undefined ? meals : Arr.filter(meals, (meal) => meal.id === mealId);
      // The list follows the days with a delay: it says where to look, and each day what is there.
      for (const date of Arr.dedupe([today, ...Arr.map(listed, (meal) => meal.date)])) {
        const day = yield* journal.day(date);
        const there = Arr.filter(day.meals, (meal) => mealId === undefined || meal.id === mealId);
        if (Arr.isArrayNonEmpty(there)) return Arr.max(Arr.map(there, (meal) => ({ date, meal })), latestEaten);
      }
      return yield* ActionRefused.make({ reason: 'meal_not_found' });
    });

    return CoachActions.of({
      logMeal: Effect.fn('CoachGestures.logMeal')(function* ({ daysAgo, description: text, time }, callId) {
        const { timeZone } = yield* journal.body;
        const habits = yield* journal.habits;
        const saidAt = eatenAt({ now, timeZone, daysAgo, time });
        const record = personalRecord(habits, timeZone);
        const request = { person, language, text, eatenAt: saidAt, record };

        const known = yield* reader.remembered(request);
        const { estimation, model } = Option.isSome(known) ? known.value : yield* paidFor(callId, reader.text(request));
        const { items, mealType, scale, title, uncertainty: spread } = estimation;
        const date = dayKey(saidAt, timeZone);
        const { meals } = yield* journal.day(date);
        return yield* keep(callId, date, {
          _tag: 'Log',
          eatenAt: placeInSlot({ mealType, loggedAt: saidAt, recent: [...meals, ...habits.meals], timeZone }),
          mealType,
          title,
          spread,
          scale: scale === '' ? null : scale,
          model,
          items: Arr.map(items, foodOf),
        });
      }),
      fixMeal: Effect.fn('CoachGestures.fixMeal')(function* ({ correction, mealId }, callId) {
        const { date, meal } = yield* target(mealId);
        const { timeZone } = yield* journal.body;
        // The plate itself, so what the estimate missed can be seen rather than guessed.
        const image = yield* Option.match(Arr.head(meal.photos), {
          onNone: () => Effect.succeed(null),
          onSome: (key) => photos.read({ key }).pipe(Effect.provideContext(host)),
        });
        const { estimation } = yield* paidFor(
          callId,
          reader.correction({
            person,
            language,
            previous: toEstimation(meal),
            correction,
            eatenAt: meal.eatenAt,
            timeZone,
            ...(image === null ? {} : { image }),
          }),
        );
        const { items, mealType, title, uncertainty: spread } = estimation;
        return yield* keep(callId, date, {
          _tag: 'Fix',
          mealId: meal.id,
          words: correction,
          title,
          mealType,
          spread,
          items: Arr.map(items, foodOf),
        });
      }),
      removeMeal: Effect.fn('CoachGestures.removeMeal')(function* ({ mealId }, callId) {
        const { date, meal } = yield* target(mealId);
        return yield* keep(callId, date, { _tag: 'Remove', mealId: meal.id });
      }),
      setLever: Effect.fn('CoachGestures.setLever')(function* ({ kind, target: aimed, title }, callId) {
        const { today } = yield* journal.body;
        const lever = { weekOf: mondayOf(today), title, kind, target: Math.round(aimed) };
        yield* levers.send(SetLever.make({ turn, attempt, lever }), named(callId, 'lever')).pipe(stopped);
        return lever;
      }),
      readDays: Effect.fn('CoachGestures.readDays')(function* (count) {
        const { body } = yield* journal.body;
        const days = yield* journal.lastDays(count);
        return progressDays({ days, body, now, count });
      }),
      readWeights: Effect.fn('CoachGestures.readWeights')(function* (weeks) {
        const { body } = yield* journal.body;
        return weighInsSince({ weighIns: body.weighIns, since: now - weeks * 7 * DAY_MS });
      }),
    });
  });
});
