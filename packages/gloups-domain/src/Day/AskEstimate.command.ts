import * as Domain from '@alchemy.run/domain';
import * as Schema from 'effect/Schema';

import { QuotaExhausted } from '../Account/QuotaExhausted.rejection.ts';
import { AnalysisReserved } from '../Account/ReserveAnalysis.command.ts';
import { NotYours } from '../NotYours.rejection.ts';
import { GivenInstant, Instant } from '../rules/calendar.ts';
import { Language } from '../rules/language.ts';
import { Session } from '../Session.middleware.ts';
import { Throttle } from '../Throttle.middleware.ts';
import { DayId } from './Day.id.ts';
import { Id, Note, PhotoKey, Words } from './limits.ts';
import { MealNotFound } from './MealNotFound.rejection.ts';
import { Aim } from './Reading.ts';
import { MealRemoved } from './RemoveMeal.command.ts';

/** Something is to be read. It keeps what was said, never the prompt: the reader looks the rest up when it runs. */
export class EstimateAsked extends Domain.Event('EstimateAsked', {
  readingId: Schema.String,
  mealId: Schema.String,
  aim: Aim,
  eatenAt: Instant,
  language: Language,
}) {}

const positiveUpTo = (maximum: number) =>
  Schema.Finite.check(Schema.isGreaterThan(0), Schema.isLessThanOrEqualTo(maximum));

const AimInput = Schema.Union([
  Schema.TaggedStruct('NewMeal', {
    evidence: Schema.Union([
      Schema.TaggedStruct('Words', { text: Words, spoken: Schema.Boolean }),
      Schema.TaggedStruct('Photo', {
        /** A photo already sent for this very meal. */
        key: PhotoKey,
        note: Schema.NullOr(Note),
        depth: Schema.NullOr(
          Schema.Struct({ distanceCm: positiveUpTo(300), frameWidthCm: positiveUpTo(200) }),
        ),
      }),
    ]),
  }),
  Schema.TaggedStruct('MoreFoods', { text: Words }),
  Schema.TaggedStruct('Correction', { text: Words }),
]);

/**
 * Asks the model what was eaten, and sets an analysis aside for it. The day
 * shows it being read until the answer lands, or says that none came.
 */
export class AskEstimate extends Domain.Command('AskEstimate', {
  middleware: [Session, Throttle],
  input: {
    day: DayId,
    readingId: Id,
    /** For a new meal, the name it will have. Asked for again under another reading, it is still one meal. */
    mealId: Id,
    aim: AimInput,
    eatenAt: GivenInstant,
    /** What the person reads, so the foods are named in it. */
    language: Language,
  },
  events: [EstimateAsked, MealRemoved, AnalysisReserved],
  rejects: [NotYours, QuotaExhausted, MealNotFound],
}) {}
