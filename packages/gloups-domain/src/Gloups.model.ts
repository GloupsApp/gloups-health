import * as Domain from '@alchemy.run/domain';
import * as Layer from 'effect/Layer';

import { Account } from './Account/Account.aggregate.ts';
import { Me, MeLive } from './Account/Me.view.ts';
import { Body } from './Body/Body.aggregate.ts';
import { BodySheet, BodySheetLive } from './Body/BodySheet.view.ts';
import { AskingEstimate } from './Day/AskingEstimate.decision.ts';
import { Day } from './Day/Day.aggregate.ts';
import { DaySheet, DaySheetLive } from './Day/DaySheet.view.ts';
import { EatingPlanned } from './Day/EatingPlanned.decision.ts';
import { MovingMeal } from './Day/MovingMeal.decision.ts';

/** Everything Gloups knows and every rule it keeps. The server hosts it, and the phone runs its rules offline. */
export class Gloups extends Domain.Model('Gloups', {
  aggregates: [Account, Body, Day],
  decisions: [AskingEstimate, EatingPlanned, MovingMeal],
  views: [Me, BodySheet, DaySheet],
}) {}

/** What the model needs to run: `Gloups.layer(GloupsHandlers)`. */
export const GloupsHandlers = Layer.mergeAll(MeLive, BodySheetLive, DaySheetLive);
