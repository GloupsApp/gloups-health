import * as Domain from '@alchemy.run/domain';
import { describe, expect, it } from '@effect/vitest';
import * as Arr from 'effect/Array';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Order from 'effect/Order';
import * as Rec from 'effect/Record';
import * as Stream from 'effect/Stream';

import { Account } from '../src/Account/Account.aggregate.ts';
import { HealthConsentGiven } from '../src/Account/GiveHealthConsent.command.ts';
import { PlanStarted } from '../src/Account/RecordStoreEvent.command.ts';
import { KitchenSet } from '../src/Account/ChangeKitchen.command.ts';
import { Body } from '../src/Body/Body.aggregate.ts';
import { ProfileSaved } from '../src/Body/SaveProfile.command.ts';
import { HealthSynced } from '../src/Body/SyncHealth.command.ts';
import { WeighedIn } from '../src/Body/WeighIn.command.ts';
import { TurnOpened } from '../src/Coach/AskCoach.command.ts';
import { CoachThread } from '../src/Coach/CoachThread.aggregate.ts';
import { CoachTurn } from '../src/Coach/CoachTurn.aggregate.ts';
import { TurnEnded } from '../src/Coach/EndTurn.command.ts';
import { turnOf } from '../src/Coach/Turn.id.ts';
import { CurrentPerson } from '../src/CurrentPerson.context.ts';
import { Day } from '../src/Day/Day.aggregate.ts';
import { dayOf } from '../src/Day/Day.id.ts';
import { MealLogged } from '../src/Day/LogMeal.command.ts';
import { MealPlanned } from '../src/Day/PlanMeal.command.ts';
import { assembleExport } from '../src/Export/assemble-export.ts';
import { Gloups, GloupsHandlers } from '../src/Gloups.model.ts';
import { GloupsApi } from '../src/GloupsApi.api.ts';
import { FavoritePinned } from '../src/Kitchen/PinFavorite.command.ts';
import { Favorites } from '../src/Kitchen/Favorites.aggregate.ts';
import { PantrySet } from '../src/Kitchen/ChangePantry.command.ts';
import { ShoppingList } from '../src/Kitchen/ShoppingList.aggregate.ts';
import type { PersonId } from '../src/Person.id.ts';
import { Session } from '../src/Session.middleware.ts';
import { Throttle, Throttled } from '../src/Throttle.middleware.ts';
import { asked, said } from './Coach.fixtures.ts';
import { sam } from './Day.fixtures.ts';
import golden from './Export.golden.json' with { type: 'json' };
import * as kept from './Export.kept.ts';
import { model, outside } from './Gloups.fixtures.ts';

/** The Api, as this person sees it. */
const servedTo = (personId: PersonId, throttle: Layer.Layer<Throttle> = Layer.succeed(Throttle, (effect) => effect)) =>
  GloupsApi.layerClientInProcess.pipe(
    Layer.provide([
      Layer.succeed(Session, (effect) => Effect.provideService(effect, CurrentPerson, { personId })),
      throttle,
    ]),
    Layer.provideMerge(Gloups.layer(GloupsHandlers)),
    Layer.provide([Domain.InMemory, model(), outside().layer]),
  );

const utc = DateTime.makeUnsafe;
const { person } = kept;

/** Writes the person of `Export.kept.ts`, each thing at the time it happened. */
const written = Effect.gen(function* () {
  const start = utc(kept.createdAt);
  const options = { commandId: 'import' };
  const accounts = yield* Account;
  const bodies = yield* Body;
  const days = yield* Day;
  const lists = yield* ShoppingList;
  const favorites = yield* Favorites;
  const turns = yield* CoachTurn;
  const threads = yield* CoachThread;

  yield* accounts.import(
    person,
    [
      { event: KitchenSet.make({ kitchen: kept.kitchen }), at: start },
      { event: PlanStarted.make({ product: 'plus', paidUntil: null, saidAt: kept.createdAt }), at: start },
      { event: HealthConsentGiven.make(kept.consent), at: utc(kept.consent.givenAt) },
    ],
    options,
  );
  const [typed, synced] = kept.weighIns;
  if (typed === undefined || synced === undefined) return yield* Effect.die('one of each');
  yield* bodies.import(
    person,
    [
      { event: ProfileSaved.make({ profile: kept.profile }), at: start },
      // The later one first: they are told in the order of their readings.
      { event: HealthSynced.make({ activity: Arr.reverse(kept.activity), weights: [synced] }), at: utc(synced.at) },
      { event: WeighedIn.make(typed), at: utc(synced.at) },
    ],
    options,
  );
  yield* lists.import(person, [{ event: PantrySet.make({ pantry: kept.pantry }), at: start }], options);
  const pinned = Arr.sort(
    kept.favorites,
    Order.mapInput(Order.Number, ({ pinnedAt }: { readonly pinnedAt: number }) => pinnedAt),
  );
  yield* favorites.import(
    person,
    Arr.map(pinned, ({ favorite, pinnedAt }) => ({ event: FavoritePinned.make({ favorite }), at: utc(pinnedAt) })),
    options,
  );
  const lived = yield* Effect.forEach(
    [
      ...Arr.map(Rec.toEntries(kept.meals), ([date, meals]) => ({
        date,
        events: Arr.map(meals, (meal) => MealLogged.make({ meal })),
      })),
      ...Arr.map(Rec.toEntries(kept.plans), ([date, plans]) => ({
        date,
        events: Arr.map(plans, (plan) => MealPlanned.make({ plan })),
      })),
    ],
    ({ date, events }) => days.import(dayOf(person, date), Arr.map(events, (event) => ({ event, at: start })), options),
    { concurrency: 1 },
  );
  const talks = Arr.map(kept.talks, ([question, answer], index) => ({
    turn: turnOf(person, `t-${index}`),
    question,
    answer,
  }));
  const spoken = yield* Effect.forEach(
    talks,
    ({ answer, question, turn }) =>
      turns.import(
        turn,
        [
          { event: asked(question.content), at: utc(question.at) },
          { event: said({ text: answer.content }), at: utc(answer.at) },
        ],
        options,
      ),
    { concurrency: 1 },
  );
  const thread = yield* threads.import(
    person,
    Arr.flatMap(talks, ({ answer, question, turn }) => [
      { event: TurnOpened.make({ turn }), at: utc(question.at) },
      { event: TurnEnded.make({ turn }), at: utc(answer.at) },
    ]),
    options,
  );
  return [...lived, ...spoken, thread];
});

/** What the app does, once the server has caught up with these: the account, then each of its months, then the coach. */
const exported = Effect.fnUntraced(function* (atLeast: Effect.Success<typeof written> = []) {
  const api = yield* GloupsApi.Client;
  const account = yield* api.ExportAccount({}, { atLeast });
  const months = yield* Effect.forEach(account.months, (month) => api.ExportMonth({ month }, { atLeast }), {
    concurrency: 1,
  });
  const exchanges = yield* api.ExportCoach.entries({}, { atLeast }).pipe(Stream.runCollect);
  return { account, months, exchanges };
});

describe('an export', () => {
  it.live('is the one people already hold copies of', () =>
    Effect.gen(function* () {
      const receipts = yield* written;
      const { account, exchanges, months } = yield* exported(receipts);

      expect(account.months).toEqual(['2026-10', '2026-11', '2026-12']);
      const file = assembleExport({
        account,
        months,
        exchanges,
        createdAt: kept.createdAt,
        exportedAt: Date.parse(golden.exportedAt),
      });
      expect<unknown>(file).toEqual(golden);
    }).pipe(Effect.provide(servedTo(person))),
  );

  it.live('of someone who did nothing yet is empty, not refused', () =>
    Effect.gen(function* () {
      const { account, exchanges, months } = yield* exported();
      expect(account).toMatchObject({
        account: { tier: 'FREE', healthConsentVersion: null, healthConsentAt: null },
        profile: null,
        weighIns: [],
        months: [],
      });
      expect([...months, ...exchanges]).toEqual([]);
    }).pipe(Effect.provide(servedTo(person))),
  );

  it.live("holds nothing of anyone else's", () =>
    Effect.gen(function* () {
      const receipts = yield* written;
      const { account, exchanges } = yield* exported(receipts);
      const api = yield* GloupsApi.Client;
      const october = yield* api.ExportMonth({ month: '2026-10' });
      expect(account).toMatchObject({ account: { email: 'sam@example.test' }, months: [], favorites: [] });
      expect(october).toEqual({ meals: [], plannedMeals: [] });
      expect(exchanges).toEqual([]);
    }).pipe(Effect.provide(servedTo(sam))),
  );

  it.live('is limited, as it reads a lot', () =>
    Effect.gen(function* () {
      const api = yield* GloupsApi.Client;
      const refusals = yield* Effect.all(
        [
          api.ExportAccount({}).pipe(Effect.flip),
          api.ExportMonth({ month: '2026-10' }).pipe(Effect.flip),
          api.ExportCoach({}).pipe(Effect.flip),
        ],
        { concurrency: 1 },
      );
      expect(refusals).toEqual([Throttled.make(), Throttled.make(), Throttled.make()]);
    }).pipe(Effect.provide(servedTo(person, Layer.succeed(Throttle, () => Throttled.make())))),
  );
});
