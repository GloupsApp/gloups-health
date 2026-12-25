import * as Domain from '@alchemy.run/domain';
import * as Arr from 'effect/Array';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { isPersonId, mustOwn } from '../owned.ts';
import { PersonId } from '../Person.id.ts';
import { pendingReview } from '../rules/body.ts';
import { MAX_ADJUST_KCAL } from '../rules/budget-review.ts';
import { goalRefusal, savedProfile } from '../rules/profile.ts';
import { AcknowledgeReview, ReviewAcknowledged } from './AcknowledgeReview.command.ts';
import { budgetReview, healthNews, isAdult } from './body-rules.ts';
import { BodyState, foldBody, unknownBody } from './Body.state.ts';
import { CorrectWeighIn, WeighInCorrected } from './CorrectWeighIn.command.ts';
import { DeleteWeighIn, WeighInDeleted } from './DeleteWeighIn.command.ts';
import { ReviewBudget } from './ReviewBudget.command.ts';
import { GoalRefused, NotAnAdult, ProfileIncomplete, ProfileSaved, SaveProfile } from './SaveProfile.command.ts';
import { SetTimeZone } from './SetTimeZone.command.ts';
import { HealthSynced, SyncHealth } from './SyncHealth.command.ts';
import { NothingToUndo, ReviewUndone, UndoReview } from './UndoReview.command.ts';
import { WeighedIn, WeighIn } from './WeighIn.command.ts';
import { WeighInNotFound } from './WeighInNotFound.rejection.ts';

/** One person's body: who they are, what the scale and the watch say, and the reviews of their budget. */
export class Body extends Domain.Aggregate('Body', {
  id: PersonId,
  state: BodyState,
  initial: unknownBody,
  commands: [
    SaveProfile,
    SetTimeZone,
    WeighIn,
    CorrectWeighIn,
    DeleteWeighIn,
    SyncHealth,
    AcknowledgeReview,
    UndoReview,
    ReviewBudget,
  ],
  keyOf: (command) => command.person,
  invariants: {
    ADeletedReadingNeverComesBackFromASync: ({ deleted, weighIns }) =>
      Arr.every(weighIns, ({ at, source }) => source === 'manual' || !Arr.contains(deleted, at)),
    TheCorrectionStaysWithinBounds: ({ adjustKcal }) => Math.abs(adjustKcal) <= MAX_ADJUST_KCAL,
  },
  transitions: {
    ASyncNeverOverrulesATypedReading: ({ after, before, command }) =>
      command._tag !== 'SyncHealth' ||
      Arr.every(
        before.weighIns,
        ({ at, kg, source }) =>
          source === 'health' ||
          Arr.some(after.weighIns, (one) => one.at === at && one.kg === kg && one.source === source),
      ),
  },
  decide: {
    SaveProfile: Effect.fn(function* (body, command, { now }) {
      yield* mustOwn(command.person, isPersonId);
      const at = DateTime.toEpochMillis(now);
      const profile = savedProfile({ known: body.profile, said: command.profile });
      if (profile === null) return yield* ProfileIncomplete.make();
      if (!isAdult({ birthYear: profile.birthYear, now: at })) return yield* NotAnAdult.make();
      const reason = goalRefusal(profile);
      if (reason !== null) return yield* GoalRefused.make({ reason });
      const saved = ProfileSaved.make({ profile });
      return body.profile?.weightKg === profile.weightKg
        ? [saved]
        : [saved, WeighedIn.make({ at, kg: profile.weightKg })];
    }),
    SetTimeZone: Effect.fn(function* ({ profile }, { person, timeZone }) {
      yield* mustOwn(person, isPersonId);
      if (profile === null || profile.timeZone === timeZone) return [];
      return [ProfileSaved.make({ profile: { ...profile, timeZone } })];
    }),
    WeighIn: Effect.fn(function* (_, { at, kg, person }) {
      yield* mustOwn(person, isPersonId);
      return [WeighedIn.make({ at, kg })];
    }),
    CorrectWeighIn: Effect.fn(function* (body, { at, kg, person }) {
      yield* mustOwn(person, isPersonId);
      if (!Arr.some(body.weighIns, (one) => one.at === at)) return yield* WeighInNotFound.make();
      return [WeighInCorrected.make({ at, kg })];
    }),
    DeleteWeighIn: Effect.fn(function* (body, { at, person }) {
      yield* mustOwn(person, isPersonId);
      // Gone from another phone is the outcome wanted. Its instant is still remembered, for a sync that would bring it back.
      const isGone = Arr.contains(body.deleted, at) && !Arr.some(body.weighIns, (one) => one.at === at);
      return isGone ? [] : [WeighInDeleted.make({ at })];
    }),
    SyncHealth: Effect.fn(function* (body, command) {
      yield* mustOwn(command.person, isPersonId);
      const news = healthNews({ body, activity: command.activity, weights: command.weights });
      return news.activity.length === 0 && news.weights.length === 0 ? [] : [HealthSynced.make(news)];
    }),
    AcknowledgeReview: Effect.fn(function* (body, { person }) {
      yield* mustOwn(person, isPersonId);
      return pendingReview(body.reviews) === null ? [] : [ReviewAcknowledged.make({})];
    }),
    UndoReview: Effect.fn(function* (body, { person }) {
      yield* mustOwn(person, isPersonId);
      const move = Arr.findLast(body.reviews, (review) => review.undoneAt === null && review.deltaKcal !== 0);
      if (Option.isNone(move)) return yield* NothingToUndo.make();
      return [ReviewUndone.make({ reviewedAt: move.value.at, deltaKcal: move.value.deltaKcal })];
    }),
    ReviewBudget: (body, { window }, { now }) => budgetReview({ body, days: window, now: DateTime.toEpochMillis(now) }),
  },
  evolve: foldBody,
  reply: {
    SyncHealth: (_, events) => {
      const synced = Arr.filter(events, (event) => event._tag === 'HealthSynced');
      return {
        daysWritten: Arr.flatMap(synced, ({ activity }) => activity).length,
        weightsWritten: Arr.flatMap(synced, ({ weights }) => weights).length,
      };
    },
  },
}) {}
