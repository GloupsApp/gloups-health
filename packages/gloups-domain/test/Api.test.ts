import * as Domain from '@alchemy.run/domain';
import { describe, expect, it } from '@effect/vitest';
import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';
import * as FetchHttpClient from 'effect/http/FetchHttpClient';
import * as HttpEffect from 'effect/http/HttpEffect';
import * as Layer from 'effect/Layer';

import { QuotaExhausted } from '../src/Account/QuotaExhausted.rejection.ts';
import { CurrentPerson } from '../src/CurrentPerson.context.ts';
import { runOf } from '../src/Day/Reading.ts';
import { Gloups, GloupsHandlers } from '../src/Gloups.model.ts';
import { GloupsApi } from '../src/GloupsApi.api.ts';
import { NotYours } from '../src/NotYours.rejection.ts';
import { PersonId } from '../src/Person.id.ts';
import { DEFAULT_KITCHEN } from '../src/rules/kitchen.ts';
import { FREE_ANALYSES_PER_DAY } from '../src/rules/quota.ts';
import { Session, Unauthorized } from '../src/Session.middleware.ts';
import { Throttle } from '../src/Throttle.middleware.ts';
import { turnOf } from '../src/Coach/Turn.id.ts';
import { alex, monday, noon, rice, sam, tuesday } from './Day.fixtures.ts';
import { model, outside, silence } from './Gloups.fixtures.ts';

/** Whoever the header names is signed in, as the server's own session would find. */
const SessionByHeader = Layer.succeed(Session, (effect, { headers }) => {
  const { person } = headers;
  return person === undefined
    ? Unauthorized.make()
    : Effect.provideService(effect, CurrentPerson, { personId: PersonId.make(person) });
});
const Unlimited = Layer.succeed(Throttle, (effect) => effect);

/** The model and its Api, each test with its own, over a model that says nothing. */
const Served = Layer.mergeAll(
  Gloups.layer(GloupsHandlers).pipe(Layer.provide([Domain.InMemory, model(silence), outside().layer])),
  SessionByHeader,
  Unlimited,
);

/** The way to the Api over HTTP, with the server in this process. */
const OverHttp = Layer.unwrap(
  Effect.gen(function* () {
    const handler = HttpEffect.toWebHandler((yield* GloupsApi).fetch);
    return Domain.protocolHttp('http://gloups.test/api').pipe(
      Layer.provide(FetchHttpClient.layer),
      Layer.provide(Layer.succeed(FetchHttpClient.Fetch, (input, init) => handler(new Request(input, init)))),
    );
  }),
).pipe(Layer.provide(Served));

const as = (person: PersonId) => ({ headers: { person } });
/** Reads made after it see what it wrote. */
const strongly = (person: PersonId) => ({ ...as(person), consistency: 'strong' }) as const;

const riceBowl = {
  day: monday,
  mealId: 'm-1',
  eatenAt: noon,
  mealType: 'lunch',
  source: 'manual',
  title: 'Rice bowl',
  spread: 0,
  photos: [],
  items: [rice],
} as const;

const plate = (n: number) =>
  ({
    day: monday,
    readingId: `r-${n}`,
    mealId: `p-${n}`,
    aim: { _tag: 'NewMeal', evidence: { _tag: 'Words', text: 'a bowl of rice', spoken: false } },
    eatenAt: noon,
    language: 'en',
  }) as const;

const named = (entry: (typeof GloupsApi.serves)[number]): string => {
  if (entry.kind === 'Command') return entry.tag;
  return entry.kind === 'View' ? entry.viewName : entry.queryName;
};
/** They name nobody: they answer of whoever asks, or of a product, which is nobody's. */
const ABOUT_WHOEVER_ASKS = [
  'MealHistory',
  'FindProduct',
  'SearchProducts',
  'ProductAlternatives',
  'OfflineManifest',
  'ExportAccount',
  'ExportMonth',
  'ExportCoach',
];

describe('what the Api serves', () => {
  it('leaves out the commands only the server sends', () => {
    const served = Arr.map(GloupsApi.commands, ({ tag }): string => tag);
    const kept = Arr.filter(
      Arr.map(Gloups.commands, ({ tag }): string => tag),
      (tag) => !Arr.contains(served, tag),
    );
    expect(new Set(kept)).toEqual(
      new Set([
        'RecordStoreEvent',
        'ReserveAnalysis',
        'ReturnAllowance',
        'ReviewBudget',
        'RestartReading',
        'SpotFood',
        'RecordEstimate',
        'FailEstimate',
        'ExpireEstimate',
        'RemoveBoxes',
        'DropLines',
        'DraftBatch',
        'RedraftDish',
        'RestartRun',
        'WritePart',
        'EndRun',
        'FailRun',
        'ExpireRun',
        'BeginAnswer',
        'WriteAnswer',
        'RestartAnswer',
        'UseTool',
        'FinishTurn',
        'FailTurn',
        'ExpireTurn',
        'EndTurn',
        'StrikeTurns',
        'ReserveCoachAnalysis',
        'KeepCoachGesture',
        'SetLever',
      ]),
    );
  });

  it('leaves out the views only the server reads', () => {
    const served = Arr.map(GloupsApi.serves, named);
    const names = Arr.map(Gloups.views, ({ viewName }): string => viewName);
    expect(Arr.difference(names, served)).toEqual(['CoachExchange']);
  });

  it.each(Arr.map(GloupsApi.serves, (entry) => [named(entry), entry] as const))(
    '%s asks who is there, and can refuse them',
    (name, entry) => {
      const { middleware = [], rejects = [] } = entry.kind === 'Command' ? entry : entry.definition;
      expect(middleware).toContain(Session);
      if (!Arr.contains(ABOUT_WHOEVER_ASKS, name)) expect(rejects).toContain(NotYours);
    },
  );
});

it.each(
  Arr.flatMap(GloupsApi.serves, (entry) => (entry.kind === 'View' ? [] : [[named(entry), entry] as const])),
)('%s is counted against whoever asks too often', (_, entry) => {
  const { middleware = [] } = entry.kind === 'Command' ? entry : entry.definition;
  // After `Session`, which says who asks.
  expect(middleware).toEqual([Session, Throttle]);
});

describe('a person, over the Api', () => {
  it.live('writes on their account, body and days, and reads it back', () =>
    Effect.gen(function* () {
      const phone = yield* GloupsApi.client;
      yield* phone.GiveHealthConsent({ person: sam, version: 1 }, strongly(sam));
      yield* phone.WeighIn({ person: sam, at: noon, kg: 72 }, strongly(sam));
      yield* phone.LogMeal(riceBowl, strongly(sam));
      yield* phone.MoveMeal(
        { from: monday, to: tuesday, mealId: 'm-1', eatenAt: noon, mealType: 'dinner' },
        strongly(sam),
      );

      const seen = yield* Effect.all(
        {
          account: phone.Me.get(sam, as(sam)),
          body: phone.BodySheet.get(sam, as(sam)),
          left: phone.DaySheet.get(monday, as(sam)),
          reached: phone.DaySheet.get(tuesday, as(sam)),
        },
        { concurrency: 1 },
      );
      expect(seen).toMatchObject({
        account: { consent: { version: 1 } },
        body: { weighIns: [{ at: noon, kg: 72 }] },
        left: { meals: [] },
        reached: { meals: [{ id: 'm-1', title: 'Rice bowl', mealType: 'dinner' }] },
      });
    }).pipe(Effect.scoped, Effect.provide(OverHttp)),
  );

  it.live('has the readings of their days counted on their account', () =>
    Effect.gen(function* () {
      const phone = yield* GloupsApi.client;
      yield* Effect.forEach(Arr.range(1, FREE_ANALYSES_PER_DAY), (n) => phone.AskEstimate(plate(n), strongly(sam)), {
        concurrency: 1,
      });
      const refused = yield* phone.AskEstimate(plate(FREE_ANALYSES_PER_DAY + 1), as(sam)).pipe(Effect.flip);

      expect(refused).toBeInstanceOf(QuotaExhausted);
      const account = yield* phone.Me.get(sam, as(sam));
      const sheet = yield* phone.DaySheet.get(monday, as(sam));
      expect(account?.analyses.ids).toEqual(
        Arr.map(['r-1', 'r-2', 'r-3'], (readingId) => runOf({ day: monday, readingId })),
      );
      expect(sheet).toMatchObject({ reading: [{ id: 'r-1' }, { id: 'r-2' }, { id: 'r-3' }] });
    }).pipe(Effect.scoped, Effect.provide(OverHttp)),
  );

  it.live("neither writes nor reads what is someone else's", () =>
    Effect.gen(function* () {
      const phone = yield* GloupsApi.client;
      yield* phone.LogMeal(riceBowl, strongly(sam));
      const refusals = yield* Effect.all(
        [
          phone.SetKitchen({ person: sam, kitchen: DEFAULT_KITCHEN }, as(alex)).pipe(Effect.flip),
          phone.WeighIn({ person: sam, at: noon, kg: 72 }, as(alex)).pipe(Effect.flip),
          phone.RemoveMeal({ day: monday, mealId: 'm-1' }, as(alex)).pipe(Effect.flip),
          phone.AskEstimate(plate(1), as(alex)).pipe(Effect.flip),
          phone.Me.get(sam, as(alex)).pipe(Effect.flip),
          phone.BodySheet.get(sam, as(alex)).pipe(Effect.flip),
          phone.DaySheet.get(monday, as(alex)).pipe(Effect.flip),
          phone.Conversation.get(sam, as(alex)).pipe(Effect.flip),
          phone.CookingSheet.get(sam, as(alex)).pipe(Effect.flip),
          phone.AskCoach({ turn: turnOf(sam, 'one'), message: 'What to eat?', language: 'en' }, as(alex)).pipe(Effect.flip),
          phone.EraseAccount({ person: sam }, as(alex)).pipe(Effect.flip),
        ],
        { concurrency: 1 },
      );
      const sheet = yield* phone.DaySheet.get(monday, as(sam));
      expect(refusals).toEqual(Arr.map(refusals, () => NotYours.make()));
      expect(sheet).toMatchObject({ meals: [{ id: 'm-1' }], reading: [] });
    }).pipe(Effect.scoped, Effect.provide(OverHttp)),
  );

  it.live('is told to sign in when nobody is', () =>
    Effect.gen(function* () {
      const phone = yield* GloupsApi.client;
      const refusals = yield* Effect.all(
        [phone.LogMeal(riceBowl).pipe(Effect.flip), phone.DaySheet.get(monday).pipe(Effect.flip)],
        { concurrency: 1 },
      );
      expect(refusals).toEqual([Unauthorized.make(), Unauthorized.make()]);
    }).pipe(Effect.scoped, Effect.provide(OverHttp)),
  );
});

/** What someone would build to try the commands the Api leaves out: it knows every name in the model. */
class ForgedApi extends Domain.Api('ForgedApi', { model: Gloups }) {}

it.live('nobody gives themselves a paid plan', () =>
  Effect.gen(function* () {
    const forged = yield* ForgedApi.client;
    // The forged client does reach the server.
    yield* forged.GiveHealthConsent({ person: sam, version: 1 }, strongly(sam));
    const bought = { person: sam, type: 'INITIAL_PURCHASE', product: 'plus', paidUntil: null, saidAt: noon };
    const outcome = yield* forged.RecordStoreEvent(bought, strongly(sam)).pipe(Effect.exit);
    const account = yield* forged.Me.get(sam, as(sam));

    expect(String(outcome)).toContain('Unknown request tag: RecordStoreEvent');
    expect(account).toMatchObject({ consent: { version: 1 }, plan: { paid: false } });
  }).pipe(Effect.scoped, Effect.provide(OverHttp)),
);
