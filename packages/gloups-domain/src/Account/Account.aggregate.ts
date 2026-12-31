import * as Domain from '@alchemy.run/domain';
import * as Arr from 'effect/Array';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';

import { isPersonId, mustOwn } from '../owned.ts';
import { PersonId } from '../Person.id.ts';
import { billingAction } from '../rules/billing.ts';
import { changedKitchen } from '../rules/kitchen.ts';
import { MAX_WASTED } from '../rules/quota.ts';
import { AccountState, foldAccount, newAccount } from './Account.state.ts';
import { reserveAnalysis } from './allowance.ts';
import { ChangeKitchen, KitchenSet } from './ChangeKitchen.command.ts';
import { GiveHealthConsent, HealthConsentGiven } from './GiveHealthConsent.command.ts';
import { QuestionReserved } from './QuestionReserved.event.ts';
import { PlanEnded, PlanStarted, RecordStoreEvent } from './RecordStoreEvent.command.ts';
import { ReserveAnalysis } from './ReserveAnalysis.command.ts';
import { AnalysisReturned, QuestionReturned, ReturnAllowance } from './ReturnAllowance.command.ts';

/** One person's account: what they agreed to, their kitchen, their plan and what the free tier has left. */
export class Account extends Domain.Aggregate('Account', {
  id: PersonId,
  state: AccountState,
  initial: newAccount,
  commands: [GiveHealthConsent, ChangeKitchen, RecordStoreEvent, ReserveAnalysis, ReturnAllowance],
  events: [QuestionReserved],
  keyOf: (command) => command.person,
  transitions: {
    ALateStoreEventChangesNothing: ({ before, command, events }) =>
      command._tag !== 'RecordStoreEvent' || command.saidAt >= before.plan.saidAt || events.length === 0,
  },
  decide: {
    GiveHealthConsent: Effect.fn(function* (_, command, { now }) {
      yield* mustOwn(command.person, isPersonId);
      return [HealthConsentGiven.make({ version: command.version, givenAt: DateTime.toEpochMillis(now) })];
    }),
    ChangeKitchen: Effect.fn(function* ({ kitchen }, { change, person }) {
      yield* mustOwn(person, isPersonId);
      return [KitchenSet.make({ kitchen: changedKitchen({ kitchen, change }) })];
    }),
    RecordStoreEvent: ({ plan }, { paidUntil, product, saidAt, type }) => {
      const action = billingAction(type, paidUntil);
      if (action === 'none' || saidAt < plan.saidAt) return [];
      return action === 'grant'
        ? [PlanStarted.make({ product: product ?? 'unknown', paidUntil, saidAt })]
        : [PlanEnded.make({ saidAt })];
    },
    ReserveAnalysis: (account, { runId }, { now }) => reserveAnalysis({ account, runId, now }),
    ReturnAllowance: ({ analyses, questions }, { runId, wasted }) => {
      const comesBack = (allowance: { readonly wasted: number }) => !wasted || allowance.wasted < MAX_WASTED;
      if (Arr.contains(analyses.ids, runId)) return comesBack(analyses) ? [AnalysisReturned.make({ runId, wasted })] : [];
      return Arr.contains(questions.ids, runId) && comesBack(questions)
        ? [QuestionReturned.make({ runId, wasted })]
        : [];
    },
  },
  evolve: foldAccount,
}) {}
