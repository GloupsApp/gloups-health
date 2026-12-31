import * as Arr from 'effect/Array';

import type { Account } from '../Account/Account.aggregate.ts';
import { HealthConsentGiven } from '../Account/GiveHealthConsent.command.ts';
import { QuestionReserved } from '../Account/QuestionReserved.event.ts';
import { PlanEnded, PlanStarted } from '../Account/RecordStoreEvent.command.ts';
import { AnalysisReserved } from '../Account/ReserveAnalysis.command.ts';
import { KitchenSet } from '../Account/ChangeKitchen.command.ts';
import type { PersonId } from '../Person.id.ts';
import { dayWindow } from '../rules/calendar.ts';
import type { Person } from './PersonRows.ts';
import { type History, inTime } from './told.ts';

/** What the store last said of the plan, or the hand that granted one. */
function planOf({ subscription, user }: Person) {
  const [said] = subscription;
  const at = said?.lastEventAt ?? said?.updatedAt ?? user.createdAt;
  // A row without the instant takes whatever the store says next, as before.
  const saidAt = said?.lastEventAt ?? 0;
  if (user.tier === 'paid') {
    const event = PlanStarted.make({ product: said?.status ?? 'unknown', paidUntil: said?.expiresAt ?? null, saidAt });
    return [{ event, at }];
  }
  return said === undefined ? [] : [{ event: PlanEnded.make({ saidAt }), at }];
}

/** The runs a counter stands for, on the UTC day it was last turned over. Nothing is ever given back to them. */
function runsOf(counted: { readonly on: string | null; readonly used: number }) {
  const { on, used } = counted;
  if (on === null || used <= 0) return [];
  const { start: at } = dayWindow(on, 'UTC');
  return Arr.makeBy(used, (place) => ({ runId: `import.${place}`, on, at }));
}

export function accountHistory(person: Person): History<'Account', typeof Account, PersonId> {
  const { user } = person;
  const { allergies, cookingLevel, diet, dislikes, equipment, household, novelty } = user;
  const kitchen = {
    equipment: equipment ?? [],
    household,
    diet,
    allergies: allergies ?? [],
    dislikes,
    cookingLevel,
    novelty,
  };
  const consent =
    user.healthConsentVersion === null || user.healthConsentAt === null
      ? []
      : [
          {
            event: HealthConsentGiven.make({ version: user.healthConsentVersion, givenAt: user.healthConsentAt }),
            at: user.healthConsentAt,
          },
        ];
  return {
    aggregate: 'Account',
    id: user.id,
    events: inTime([
      { event: KitchenSet.make({ kitchen }), at: user.createdAt },
      ...consent,
      ...planOf(person),
      ...Arr.map(runsOf({ on: user.quotaDate, used: user.quotaUsed }), ({ at, on, runId }) => ({
        event: AnalysisReserved.make({ runId, on }),
        at,
      })),
      ...Arr.map(runsOf({ on: user.coachWeek, used: user.coachUsed }), ({ at, on, runId }) => ({
        event: QuestionReserved.make({ runId, week: on }),
        at,
      })),
    ]),
  };
}
