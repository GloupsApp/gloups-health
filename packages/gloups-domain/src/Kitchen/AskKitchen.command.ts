import * as Domain from '@alchemy.run/domain';
import * as Arr from 'effect/Array';
import * as Schema from 'effect/Schema';

import { QuestionReserved } from '../Account/QuestionReserved.event.ts';
import { QuotaExhausted } from '../Account/QuotaExhausted.rejection.ts';
import { Id } from '../Day/limits.ts';
import { NotYours } from '../NotYours.rejection.ts';
import { IsoDate } from '../rules/calendar.ts';
import { Language } from '../rules/language.ts';
import { Session } from '../Session.middleware.ts';
import { Throttle } from '../Throttle.middleware.ts';
import { BatchNotFound } from './BatchNotFound.rejection.ts';
import { SessionRequest, Slot } from './CookingSession.ts';
import { KitchenRunId } from './KitchenRun.id.ts';
import { Wish } from './Wish.ts';

/** The proposal has no such dish. */
export class RecipeNotFound extends Domain.Rejection('RecipeNotFound', {}, { httpApiStatus: 404 }) {}

/** Something is to be written. It keeps what was asked, never the prompt: the writer looks the rest up when it runs. */
export class KitchenAsked extends Domain.Event('KitchenAsked', { wish: Wish, language: Language }) {}

/** A run began, so whoever holds the person's cooking can find it again. */
export class KitchenRunStarted extends Domain.Event('KitchenRunStarted', { run: Schema.String }) {}

const SlotInput = Schema.Struct({ ...Slot.fields, date: IsoDate });
/** A week of three meals a day. */
const MAX_SLOTS = 21;
/** A breakfast is never boxed. */
const BoxedMoment = Schema.Literals(['lunch', 'dinner', 'snack']);

const WishInput = Schema.Union([
  Schema.TaggedStruct('Ideas', SlotInput.fields),
  Schema.TaggedStruct('Week', {
    slots: Schema.Array(SlotInput).check(Schema.isMinLength(1), Schema.isMaxLength(MAX_SLOTS)),
  }),
  Schema.TaggedStruct('Batch', {
    ...SessionRequest.fields,
    cookDate: IsoDate,
    slots: Schema.Array(Schema.Struct({ ...SlotInput.fields, mealType: BoxedMoment })).check(
      Schema.isMinLength(2),
      Schema.isMaxLength(MAX_SLOTS),
    ),
    people: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 8 })),
  }).check(
    Schema.makeFilter((wish) => Arr.every(wish.slots, (slot) => slot.date >= wish.cookDate), {
      message: 'slot_before_cooking',
    }),
  ),
  Schema.TaggedStruct('Dish', { batchId: Id, index: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)) }),
]);

/**
 * Asks the model for meals to come, and sets a question to the coach aside for
 * it. `KitchenRunSheet` shows them as they are written.
 */
export class AskKitchen extends Domain.Command('AskKitchen', {
  middleware: [Session, Throttle],
  input: {
    run: KitchenRunId,
    wish: WishInput,
    /** What the person reads, so the dishes are written in it. */
    language: Language,
  },
  events: [KitchenAsked, KitchenRunStarted, QuestionReserved],
  rejects: [NotYours, QuotaExhausted, BatchNotFound, RecipeNotFound],
}) {}
