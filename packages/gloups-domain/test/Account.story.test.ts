import * as Domain from '@alchemy.run/domain';
import { Story } from '@alchemy.run/domain/Story';
import { describe, expect, it } from '@effect/vitest';
import * as Arr from 'effect/Array';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Schema from 'effect/Schema';
import * as Str from 'effect/String';

import { Account } from '../src/Account/Account.aggregate.ts';
import { type AccountState, newAccount } from '../src/Account/Account.state.ts';
import { reserveQuestion } from '../src/Account/allowance.ts';
import { ChangeKitchen, KitchenSet } from '../src/Account/ChangeKitchen.command.ts';
import { GiveHealthConsent, HealthConsentGiven } from '../src/Account/GiveHealthConsent.command.ts';
import { Me, MeLive } from '../src/Account/Me.view.ts';
import { QuestionReserved } from '../src/Account/QuestionReserved.event.ts';
import { QuotaExhausted } from '../src/Account/QuotaExhausted.rejection.ts';
import { PlanEnded, PlanStarted, RecordStoreEvent } from '../src/Account/RecordStoreEvent.command.ts';
import { AnalysisReserved, ReserveAnalysis } from '../src/Account/ReserveAnalysis.command.ts';
import { AnalysisReturned, QuestionReturned, ReturnAllowance } from '../src/Account/ReturnAllowance.command.ts';
import { CurrentPerson } from '../src/CurrentPerson.context.ts';
import { NotYours } from '../src/NotYours.rejection.ts';
import { PersonId } from '../src/Person.id.ts';
import { isPaid } from '../src/rules/billing.ts';
import { DEFAULT_KITCHEN } from '../src/rules/kitchen.ts';
import { analysesState, questionsState } from '../src/rules/quota.ts';
import { Session } from '../src/Session.middleware.ts';
import { Throttle } from '../src/Throttle.middleware.ts';

class Accounts extends Domain.Model('Accounts', { aggregates: [Account], views: [Me] }) {}
class AccountsApi extends Domain.Api('AccountsApi', { model: Accounts, commands: ['ChangeKitchen'], views: ['Me'] }) {}

const story = Story.make(Accounts, { layer: MeLive });
const sam = PersonId.make('sam');
const alex = PersonId.make('alex');
const account = Account.ref(sam);
const asSam = Story.provide(CurrentPerson, { personId: sam });
const asAlex = Story.provide(CurrentPerson, { personId: alex });

/** A Wednesday, in the week of Monday the 7th. */
const wednesday = Date.UTC(2026, 8, 9, 15);
const HOUR = 3_600_000;

const says = (type: string, extra: Partial<Omit<RecordStoreEvent, '_tag'>> = {}) =>
  Story.when(
    RecordStoreEvent.make({ person: sam, type, product: 'yearly', paidUntil: null, saidAt: wednesday, ...extra }),
  );
const started = (extra: Partial<Omit<PlanStarted, '_tag'>> = {}) =>
  Story.then(account, PlanStarted.make({ product: 'yearly', paidUntil: null, saidAt: wednesday, ...extra }));
const nothing = Story.then(account);
const analysis = (runId: string, on = '2026-09-09') => AnalysisReserved.make({ runId, on });
const reserve = (runId: string) => Story.when(ReserveAnalysis.make({ person: sam, runId }));
const reserved = (runId: string, on?: string) => Story.then(account, analysis(runId, on));
const giveBack = (runId: string, wasted = false) => Story.when(ReturnAllowance.make({ person: sam, runId, wasted }));

/** What the account shows its owner, at this instant. */
const shows = (now: number, expected: { readonly tier: string; readonly analyses: number | null }) =>
  Story.view(Me, account, (me) => {
    const tier = isPaid(me.plan, now) ? 'paid' : 'free';
    expect({ tier, analyses: analysesState(me, now).remaining }).toEqual(expected);
  });

describe('consent', () => {
  it.effect('is dated by the server, and the latest one stands', () =>
    story(
      Story.clock(wednesday),
      asSam,
      Story.when(GiveHealthConsent.make({ person: sam, version: 1 })),
      Story.then(account, HealthConsentGiven.make({ version: 1, givenAt: wednesday })),
      Story.advance('1 hour'),
      Story.when(GiveHealthConsent.make({ person: sam, version: 2 })),
      Story.then(account, HealthConsentGiven.make({ version: 2, givenAt: wednesday + HOUR })),
      Story.view(Me, account, { consent: { version: 2, givenAt: wednesday + HOUR } }),
    ),
  );

  it.effect('is nobody else’s to give', () =>
    story(asAlex, Story.when(GiveHealthConsent.make({ person: sam, version: 1 })), Story.rejected(NotYours.make())),
  );

  it('names a version', () => {
    expect(Schema.is(GiveHealthConsent)({ _tag: 'GiveHealthConsent', person: sam, version: 0 })).toBe(false);
    expect(() => GiveHealthConsent.make({ person: sam, version: 0 })).toThrow();
  });
});

describe('the kitchen', () => {
  const change = (said: ChangeKitchen['change']) => Story.when(ChangeKitchen.make({ person: sam, change: said }));

  it.effect('is kept tidied: nothing twice, no stray space', () => {
    const tidy = { ...DEFAULT_KITCHEN, household: 4, equipment: ['hob', 'microwave', 'steamer'] as const, dislikes: 'coriander' };
    return story(
      asSam,
      change({ household: 4, equipment: { add: ['steamer', 'hob'], remove: ['oven'] }, dislikes: ' coriander ' }),
      Story.then(account, KitchenSet.make({ kitchen: tidy })),
      Story.view(Me, account, { kitchen: tidy }),
    );
  });

  it.effect('keeps what another phone said of it, whichever comes last', () =>
    story(
      asSam,
      // One phone records an allergy, another that had not heard of it changes the diet, then takes another allergy off.
      change({ allergies: { add: ['peanuts', 'milk'], remove: [] } }),
      change({ diet: 'vegan' }),
      change({ allergies: { add: [], remove: ['milk'] } }),
      Story.then(
        account,
        KitchenSet.make({ kitchen: { ...DEFAULT_KITCHEN, allergies: ['peanuts', 'milk'] } }),
        KitchenSet.make({ kitchen: { ...DEFAULT_KITCHEN, diet: 'vegan', allergies: ['peanuts', 'milk'] } }),
        KitchenSet.make({ kitchen: { ...DEFAULT_KITCHEN, diet: 'vegan', allergies: ['peanuts'] } }),
      ),
    ),
  );

  it.effect('is nobody else’s to change', () => story(asAlex, change({ household: 2 }), Story.rejected(NotYours.make())));

  it('feeds one to eight, and lists no more than a kitchen holds', () => {
    const accepts = Schema.is(ChangeKitchen.fields.change);
    expect(accepts({})).toBe(true);
    expect(accepts({ household: 1 })).toBe(true);
    expect(accepts({ household: 8 })).toBe(true);
    expect(accepts({ household: 0 })).toBe(false);
    expect(accepts({ household: 9 })).toBe(false);
    expect(accepts({ dislikes: Str.repeat('x', 200) })).toBe(true);
    expect(accepts({ dislikes: Str.repeat('x', 201) })).toBe(false);
    expect(accepts({ allergies: { add: Arr.makeBy(16, () => 'nuts'), remove: [] } })).toBe(false);
  });
});

describe('what the store says', () => {
  it.effect('starts a plan on a purchase or a renewal, keeping the product and the end date', () =>
    story(
      Story.clock(wednesday),
      says('RENEWAL', { paidUntil: wednesday + HOUR }),
      started({ paidUntil: wednesday + HOUR }),
      shows(wednesday, { tier: 'paid', analyses: null }),
      // Over at its end date, with or without an expiry event.
      shows(wednesday + HOUR, { tier: 'free', analyses: 3 }),
    ),
  );

  it.effect('starts one without an end date or a product', () =>
    story(says('INITIAL_PURCHASE', { product: null }), started({ product: 'unknown' })),
  );

  it.effect('grants an entitlement given by hand until its end date, and never one that has none', () =>
    story(
      says('NON_RENEWING_PURCHASE', { product: 'promo' }),
      nothing,
      says('NON_RENEWING_PURCHASE', { product: 'promo', paidUntil: wednesday + HOUR }),
      started({ product: 'promo', paidUntil: wednesday + HOUR }),
    ),
  );

  it.effect('ends a plan on an expiration, a refund or a pause', () =>
    story(
      Story.given(account, PlanStarted.make({ product: 'yearly', paidUntil: null, saidAt: wednesday })),
      says('EXPIRATION', { saidAt: wednesday + 1 }),
      Story.then(account, PlanEnded.make({ saidAt: wednesday + 1 })),
      shows(wednesday + 1, { tier: 'free', analyses: 3 }),
      says('REFUND', { saidAt: wednesday + 2 }),
      Story.then(account, PlanEnded.make({ saidAt: wednesday + 2 })),
      says('SUBSCRIPTION_PAUSED', { saidAt: wednesday + 3 }),
      Story.then(account, PlanEnded.make({ saidAt: wednesday + 3 })),
    ),
  );

  it.effect('leaves a cancelled plan alone: the paid period runs to its end', () =>
    story(
      says('RENEWAL', { paidUntil: wednesday + HOUR }),
      started({ paidUntil: wednesday + HOUR }),
      says('CANCELLATION', { saidAt: wednesday + 1 }),
      nothing,
      shows(wednesday + 1, { tier: 'paid', analyses: null }),
    ),
  );

  it.effect('has the last word when it speaks twice of the same instant', () =>
    story(
      says('RENEWAL'),
      started(),
      says('EXPIRATION'),
      Story.then(account, PlanEnded.make({ saidAt: wednesday })),
      shows(wednesday, { tier: 'free', analyses: 3 }),
      says('RENEWAL'),
      started(),
      shows(wednesday, { tier: 'paid', analyses: null }),
    ),
  );

  it.effect('counts in the order the store saw it, not the order it arrives', () =>
    story(
      says('RENEWAL'),
      started(),
      says('EXPIRATION', { saidAt: wednesday - 60_000 }),
      nothing,
      shows(wednesday, { tier: 'paid', analyses: null }),
      says('EXPIRATION', { saidAt: wednesday + 1 }),
      Story.then(account, PlanEnded.make({ saidAt: wednesday + 1 })),
      says('RENEWAL', { saidAt: wednesday }),
      nothing,
      shows(wednesday + 1, { tier: 'free', analyses: 3 }),
    ),
  );
});

describe('analyses', () => {
  it.effect('are three a day, until midnight UTC', () =>
    story(
      Story.clock(wednesday),
      Story.given(account, analysis('a'), analysis('b')),
      reserve('c'),
      reserved('c'),
      shows(wednesday, { tier: 'free', analyses: 0 }),
      reserve('d'),
      Story.rejected(QuotaExhausted.make({ resetsAt: Date.UTC(2026, 8, 10) })),
      Story.clock(Date.UTC(2026, 8, 9, 23, 59, 59, 999)),
      reserve('d'),
      Story.rejected(QuotaExhausted.make({ resetsAt: Date.UTC(2026, 8, 10) })),
      Story.clock(Date.UTC(2026, 8, 10)),
      reserve('d'),
      reserved('d', '2026-09-10'),
      shows(Date.UTC(2026, 8, 10), { tier: 'free', analyses: 2 }),
    ),
  );

  it.effect('are set aside once for a run, even across midnight', () =>
    story(
      Story.clock(wednesday),
      reserve('a'),
      reserved('a'),
      reserve('a'),
      nothing,
      Story.clock(Date.UTC(2026, 8, 10, 1)),
      reserve('a'),
      nothing,
    ),
  );

  it.effect('come back once when a run gave nothing', () =>
    story(
      Story.clock(wednesday),
      Story.given(account, analysis('a'), analysis('b'), analysis('c')),
      giveBack('b'),
      Story.then(account, AnalysisReturned.make({ runId: 'b', wasted: false })),
      giveBack('b'),
      nothing,
      giveBack('never asked'),
      nothing,
      shows(wednesday, { tier: 'free', analyses: 1 }),
      reserve('d'),
      reserved('d'),
      reserve('e'),
      Story.rejected(QuotaExhausted.make({ resetsAt: Date.UTC(2026, 8, 10) })),
    ),
  );

  it.effect('come back five times a day when the model was asked for nothing, and always when it was not', () => {
    const wasted = (runId: string, on?: string) => [
      reserve(runId),
      reserved(runId, on),
      giveBack(runId, true),
      Story.then(account, AnalysisReturned.make({ runId, wasted: true })),
    ];
    return story(
      Story.clock(wednesday),
      ...Arr.flatMap(['1', '2', '3', '4', '5'], (runId) => wasted(runId)),
      reserve('6'),
      reserved('6'),
      giveBack('6', true),
      nothing,
      shows(wednesday, { tier: 'free', analyses: 2 }),
      reserve('7'),
      reserved('7'),
      giveBack('7'),
      Story.then(account, AnalysisReturned.make({ runId: '7', wasted: false })),
      Story.clock(Date.UTC(2026, 8, 10)),
      ...wasted('8', '2026-09-10'),
    );
  });

  it.effect('are not counted for someone who pays, and are again once the paid period is over', () =>
    story(
      Story.clock(wednesday),
      Story.given(account, PlanStarted.make({ product: 'yearly', paidUntil: wednesday + HOUR, saidAt: wednesday })),
      reserve('a'),
      nothing,
      giveBack('a'),
      nothing,
      Story.clock(wednesday + HOUR),
      reserve('b'),
      reserved('b'),
    ),
  );
});

describe('questions to the coach', () => {
  const asked = (runId: string, week = '2026-09-07') => QuestionReserved.make({ runId, week });
  const ten = Arr.makeBy(10, (index) => `q${index}`);
  const withTen: AccountState = { ...newAccount, questions: { week: '2026-09-07', ids: ten, wasted: 0 } };
  const at = (day: number, hour = 0) => DateTime.makeUnsafe(Date.UTC(2026, 8, day, hour));

  it.effect('are ten a week, until Monday UTC', () =>
    Effect.gen(function* () {
      const tenth = { ...withTen, questions: { ...withTen.questions, ids: Arr.take(ten, 9) } };
      const last = yield* reserveQuestion({ account: tenth, runId: 'last', now: at(9) });
      expect(last).toEqual([asked('last')]);

      const sunday = yield* reserveQuestion({ account: withTen, runId: 'more', now: at(13, 23) }).pipe(Effect.flip);
      expect(sunday).toEqual(QuotaExhausted.make({ resetsAt: Date.UTC(2026, 8, 14) }));

      const monday = yield* reserveQuestion({ account: withTen, runId: 'more', now: at(14) });
      expect(monday).toEqual([asked('more', '2026-09-14')]);
    }),
  );

  it.effect('cost nothing asked again, or on a paid plan', () =>
    Effect.gen(function* () {
      const again = yield* reserveQuestion({ account: withTen, runId: 'q0', now: at(9) });
      expect(again).toEqual([]);
      const paying = { ...withTen, plan: { paid: true, paidUntil: null, saidAt: 0 } };
      const paid = yield* reserveQuestion({ account: paying, runId: 'more', now: at(9) });
      expect(paid).toEqual([]);
    }),
  );

  it.effect('come back once when a run gave nothing, without touching the analyses', () =>
    story(
      Story.clock(wednesday),
      Story.given(account, analysis('a'), asked('q1'), asked('q2')),
      giveBack('q1'),
      Story.then(account, QuestionReturned.make({ runId: 'q1', wasted: false })),
      giveBack('q1'),
      nothing,
      Story.view(Me, account, (me) => {
        expect(questionsState(me, wednesday).remaining).toBe(9);
        expect(me.analyses.ids).toEqual(['a']);
      }),
    ),
  );

  it.effect('come back five times a week when the model was asked for nothing', () => {
    const wasted = (runId: string, week?: string) => [
      Story.given(account, asked(runId, week)),
      giveBack(runId, true),
      Story.then(account, QuestionReturned.make({ runId, wasted: true })),
    ];
    return story(
      ...Arr.flatMap(['1', '2', '3', '4', '5'], (runId) => wasted(runId)),
      Story.given(account, asked('6')),
      giveBack('6', true),
      nothing,
      Story.view(Me, account, (me) => expect(questionsState(me, wednesday).remaining).toBe(9)),
      ...wasted('7', '2026-09-14'),
    );
  });

  it.effect('start a new count with a new week', () =>
    story(
      Story.given(account, asked('q1'), asked('q2', '2026-09-14')),
      Story.state(account, { questions: { week: '2026-09-14', ids: ['q2'], wasted: 0 } }),
    ),
  );
});

describe('Me', () => {
  const as = (person: PersonId) =>
    AccountsApi.clientInProcess.pipe(
      Effect.provideService(Session, Effect.provideService(CurrentPerson, { personId: person })),
      Effect.provideService(Throttle, (effect) => effect),
    );

  it.live('is for its owner alone', () =>
    Effect.gen(function* () {
      const mine = yield* as(sam);
      const { stream, version } = yield* mine.ChangeKitchen({ person: sam, change: { household: 2 } });
      const seen = yield* mine.Me.get(sam, { atLeast: { stream, version } });
      expect(seen?.kitchen.household).toBe(2);

      const theirs = yield* as(alex);
      const refused = yield* theirs.Me.get(sam).pipe(Effect.flip);
      expect(refused).toEqual(NotYours.make());
    }).pipe(Effect.scoped, Effect.provide(Accounts.layer(MeLive).pipe(Layer.provide(Domain.InMemory)))),
  );
});
