import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';
import * as Stream from 'effect/Stream';

import { Account } from '../Account/Account.aggregate.ts';
import { ReturnAllowance } from '../Account/ReturnAllowance.command.ts';
import type { Estimated } from '../Ai/Estimation.ts';
import { MealReader, type PersonalRecord } from '../Ai/MealReader.ts';
import { Body } from '../Body/Body.aggregate.ts';
import type { EstimateAsked } from '../Day/AskEstimate.command.ts';
import { Day } from '../Day/Day.aggregate.ts';
import { dateOf, type DayId } from '../Day/Day.id.ts';
import { type DayMeal, type Plate as Corrected, plateOf } from '../Day/Meal.ts';
import { type Evidence, type ReadingFailure, runOf } from '../Day/Reading.ts';
import type { RecordEstimate } from '../Day/RecordEstimate.command.ts';
import { noHabits, type PastDayMeal } from '../Journal/Habits.state.ts';
import { Habits } from '../Journal/Habits.view.ts';
import { personalRecord } from '../Journal/personal-record.ts';
import { personOf } from '../owned.ts';
import { PhotoStore } from '../PhotoStore.external.ts';
import { timeZoneOf } from '../rules/body.ts';
import { declared, type Food, toEstimation } from '../rules/meal.ts';
import { placeInSlot } from '../rules/slot.ts';
import { foodOf } from './food-of.ts';

/** Where one run says what it reads. */
export interface Said {
  /** The foods so far no longer stand. */
  readonly restarted: Effect.Effect<void>;
  readonly spotted: (food: Food) => Effect.Effect<void>;
  readonly read: (answer: Omit<RecordEstimate, '_tag' | 'day' | 'readingId' | 'attempt'>) => Effect.Effect<void>;
  readonly failed: (reason: ReadingFailure) => Effect.Effect<void>;
}

interface Plate {
  readonly day: DayId;
  readonly event: EstimateAsked;
  /** The meal foods are added to, or that is put right. */
  readonly meal: DayMeal | null;
  readonly said: Said;
}

/** What is known of a person before the model is asked. */
interface Known {
  readonly record: PersonalRecord;
  readonly meals: readonly PastDayMeal[];
}

/** Every photo kept is one. */
const mediaType = 'image/jpeg';

/** Asks the model for one plate, and says what it answers. */
export const makeReadPlate = Effect.gen(function* () {
  const accounts = yield* Account;
  const bodies = yield* Body;
  const days = yield* Day;
  const habits = yield* Habits;
  const photos = yield* PhotoStore;
  const reader = yield* MealReader;

  const known = Effect.fnUntraced(function* (day: DayId): Effect.fn.Return<Known> {
    const person = personOf(day);
    const body = yield* bodies.get(person);
    const kept = yield* habits.get(person).pipe(Effect.orDie);
    const past = Option.getOrElse(kept, () => noHabits);
    return { meals: past.meals, record: personalRecord(past, timeZoneOf(body)) };
  });

  const answered = (
    { estimation, model }: Estimated,
    { corrects = null, eatenAt, said }: Pick<Plate, 'said'> & { readonly eatenAt: number; readonly corrects?: Corrected | null },
  ) => {
    const { items, mealType, notFood, scale, title, uncertainty } = estimation;
    if (notFood) return said.failed('no_food');
    return said.read({
      title,
      mealType,
      eatenAt,
      spread: uncertainty,
      scale: scale === '' ? null : scale,
      model,
      items: Arr.map(items, foodOf),
      corrects,
    });
  };

  /** A new meal goes to the hour it belongs to: a breakfast told at noon was eaten this morning. */
  const landed = Effect.fnUntraced(function* (estimated: Estimated, { day, event, said }: Plate, { meals, record }: Known) {
    // That day as it is now: the habits can lag behind it.
    const today = yield* days.get(day);
    const before = Arr.filter(meals, ({ date }) => date !== dateOf(day));
    const eatenAt = placeInSlot({
      mealType: estimated.estimation.mealType,
      loggedAt: event.eatenAt,
      recent: [...today.meals, ...before],
      timeZone: record.timeZone,
    });
    yield* answered(estimated, { eatenAt, said });
  });

  const newMeal = Effect.fnUntraced(function* (evidence: Evidence, plate: Plate) {
    const { day, event, said } = plate;
    const person = personOf(day);
    const mine = yield* known(day);
    const request = { person, language: event.language, eatenAt: event.eatenAt, record: mine.record };

    if (evidence._tag === 'Words') {
      const asking = { ...request, text: evidence.text };
      const remembered = yield* reader.remembered(asking);
      if (Option.isSome(remembered)) {
        // Nothing is asked of the model. Given back first: a run that dies in between would keep it.
        yield* accounts.send(ReturnAllowance.make({ person, runId: runOf({ day, readingId: event.readingId }), wasted: false }));
        return yield* landed(remembered.value, plate, mine);
      }
      const estimated = yield* reader.text(asking);
      return yield* landed(estimated, plate, mine);
    }

    const { depth, key, note } = evidence;
    const image = yield* photos.read({ key });
    if (image === null) return yield* said.failed('unreadable');
    yield* reader
      .photo({ ...request, image, mediaType, ...(note === null ? {} : { note }), ...(depth === null ? {} : { depth }) })
      .pipe(
        Stream.runForEach((written) => {
          if (written._tag === 'Restarted') return said.restarted;
          return written._tag === 'Part'
            ? said.spotted(foodOf(written.part))
            : landed({ estimation: written.value, model: written.model }, plate, mine);
        }),
      );
  });

  const moreFoods = Effect.fnUntraced(function* (text: string, meal: DayMeal, { day, event, said }: Plate) {
    const { record } = yield* known(day);
    const { eatenAt, mealType, spread } = meal;
    const found = yield* reader.foods({ person: personOf(day), language: event.language, text, eatenAt, record });
    const items = Option.match(found, { onNone: () => [], onSome: Arr.map(declared) });
    if (!Arr.isArrayNonEmpty(items)) return yield* said.failed('no_food');
    // The foods alone are kept: the rest stays as the meal has it.
    yield* said.read({ title: items[0].name, mealType, eatenAt, spread, scale: null, model: '', items, corrects: null });
  });

  const correction = Effect.fnUntraced(function* (text: string, meal: DayMeal, { day, event, said }: Plate) {
    const person = personOf(day);
    const body = yield* bodies.get(person);
    // The plate itself, so what the estimate missed can be seen rather than guessed.
    const [key] = meal.photos;
    const image = key === undefined ? null : yield* photos.read({ key });
    const { eatenAt } = meal;
    const estimated = yield* reader.correction({
      person,
      language: event.language,
      previous: toEstimation(meal),
      correction: text,
      eatenAt,
      timeZone: timeZoneOf(body),
      ...(image === null ? {} : { image }),
    });
    yield* answered(estimated, { eatenAt, said, corrects: plateOf(meal) });
  });

  return (plate: Plate) => {
    const { event: { aim }, meal } = plate;
    if (aim._tag === 'NewMeal') return newMeal(aim.evidence, plate);
    // Never so: a meal takes its readings with it.
    if (meal === null) return Effect.void;
    return aim._tag === 'MoreFoods' ? moreFoods(aim.text, meal, plate) : correction(aim.text, meal, plate);
  };
});
