import * as Domain from '@alchemy.run/domain';
import * as Schema from 'effect/Schema';

import { QuotaExhausted } from '../Account/QuotaExhausted.rejection.ts';
import { AnalysisReserved } from '../Account/ReserveAnalysis.command.ts';
import { EstimateAsked } from '../Day/AskEstimate.command.ts';
import { DayId } from '../Day/Day.id.ts';
import { NotYours } from '../NotYours.rejection.ts';
import { GivenInstant } from '../rules/calendar.ts';
import { Language } from '../rules/language.ts';
import { Session } from '../Session.middleware.ts';
import { Throttle } from '../Throttle.middleware.ts';
import { PlateNotFound } from './PlateNotFound.rejection.ts';
import { TurnId } from './Turn.id.ts';

/** The plate is on its way to this day, as this meal. */
export class PlateNoted extends Domain.Event('PlateNoted', { mealId: Schema.String, day: DayId }) {}

/**
 * Notes the plate an answer portioned out, through the same analysis as a meal
 * told in words: the day shows it being read. A second tap changes nothing,
 * be it on another phone or past midnight.
 */
export class NotePlate extends Domain.Command('NotePlate', {
  middleware: [Session, Throttle],
  input: {
    turn: TurnId,
    day: DayId,
    /** The day it was last noted for, as `Conversation` shows it: a phone that missed one notes nothing. */
    shown: Schema.NullOr(DayId),
    eatenAt: GivenInstant,
    language: Language,
  },
  events: [PlateNoted, EstimateAsked, AnalysisReserved],
  rejects: [NotYours, PlateNotFound, QuotaExhausted],
}) {}
