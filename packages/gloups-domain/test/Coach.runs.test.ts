import * as InMemory from '@alchemy.run/domain/InMemory';
import { describe, expect, it } from '@effect/vitest';
import { RuntimeContext } from 'alchemy/RuntimeContext';
import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';
import * as Stream from 'effect/Stream';
import * as TestClock from 'effect/testing/TestClock';

import { Account } from '../src/Account/Account.aggregate.ts';
import { CoachActions } from '../src/Ai/CoachActions.ts';
import { AnsweringCoach, AnsweringCoachLive } from '../src/Coach/AnsweringCoach.policy.ts';
import { AskingCoach } from '../src/Coach/AskingCoach.decision.ts';
import { CancelTurn } from '../src/Coach/CancelTurn.command.ts';
import { ClearThread } from '../src/Coach/ClearThread.command.ts';
import { CoachThread } from '../src/Coach/CoachThread.aggregate.ts';
import { CoachTurn } from '../src/Coach/CoachTurn.aggregate.ts';
import { CoachTurnSheet } from '../src/Coach/CoachTurnSheet.view.ts';
import { Conversation } from '../src/Coach/Conversation.view.ts';
import type { TurnId } from '../src/Coach/Turn.id.ts';
import { CurrentPerson } from '../src/CurrentPerson.context.ts';
import { Day } from '../src/Day/Day.aggregate.ts';
import { PhotoStore } from '../src/PhotoStore.external.ts';
import { answered, besides, cafe, Coaching, one, question, scripted, type Script, two, wrote } from './Coach.fixtures.ts';
import { monday, noon, sam } from './Day.fixtures.ts';

/*
 * What a story cannot show: a story waits for its policies, so a coach that
 * says nothing would hold it for ever. Here time passes, and a run that dies is
 * delivered again, as the platform does it.
 */

/** The policy, given what it was given again each time it dies. */
const deliveredAgain = Layer.effect(
  AnsweringCoach,
  AnsweringCoach.pipe(
    Effect.map((handle) => (trigger: Parameters<typeof handle>[0]) =>
      handle(trigger).pipe(Effect.catchDefect(Effect.fail), Effect.retry({ times: 5 }), Effect.orDie),
    ),
  ),
).pipe(Layer.provide(AnsweringCoachLive));

const noPhotos = PhotoStore.toLayer(
  Effect.succeed({ read: () => Effect.succeed(null), remove: () => Effect.void, removeAll: () => Effect.void }),
);

const asSam = Effect.provideService(CurrentPerson, { personId: sam });

/** Runs this on the test's clock, at noon, with a coach that answers this way, call after call. */
const talking = <A, E>(
  { reader = {}, voices }: Pick<Script, 'reader'> & { readonly voices: readonly NonNullable<Script['voice']>[] },
  test: (calls: { asked: number; hungUp: number }) => Effect.Effect<A, E, Layer.Success<typeof model>>,
) => {
  const calls = { asked: 0, hungUp: 0 };
  const voice: NonNullable<Script['voice']> = (request) => {
    const answer = voices[calls.asked]?.(request) ?? Stream.die('nobody scripted another answer');
    calls.asked += 1;
    return answer.pipe(
      Stream.onExit((exit) =>
        Effect.sync(() => {
          if (Exit.hasInterrupts(exit)) calls.hungUp += 1;
        }),
      ),
    );
  };
  const platform = Layer.unwrap(
    Effect.clockWith((clock) => Effect.sync(() => InMemory.make({ now: () => clock.currentTimeMillisUnsafe() }).layer)),
  );
  const layer = model.pipe(Layer.provide([scripted({ reader, voice }), noPhotos, platform]), Layer.merge(RuntimeContext.phantom));
  return TestClock.setTime(noon).pipe(Effect.andThen(test(calls)), Effect.provide(layer));
};
const model = Coaching.layer(Layer.merge(besides, deliveredAgain));

const ask = (turn: TurnId) => Effect.flatMap(AskingCoach, (asking) => asking.send(question(turn))).pipe(asSam);

/** What the turn, the account and the thread hold once everything asked for so far was done. */
const shown = Effect.gen(function* () {
  yield* Effect.repeat(Effect.yieldNow, { times: 1000 });
  const sheet = yield* (yield* CoachTurnSheet).get(CoachTurn.ref(one)).pipe(Effect.orDie);
  const { analyses, questions } = yield* (yield* Account).get(sam);
  const { open } = yield* (yield* CoachThread).get(sam);
  const { meals } = yield* (yield* Day).get(monday);
  return {
    sheet: Option.getOrNull(sheet),
    held: [...analyses.ids, ...questions.ids],
    open,
    meals: Arr.map(meals, ({ title }) => title),
  };
});
const shows = (expected: object) => Effect.map(shown, (now) => expect(now).toMatchObject(expected));

/** Says this, then no word more. */
const stops = (text: string) => () => Stream.concat(Stream.succeed(wrote(text)), Stream.never);
const silent = () => Stream.never;
const dies = () => Stream.die(new Error('the host went away'));

describe('a coach that says no more', () => {
  it.effect('is given up at the deadline, which gives the question back and lets the next one come', () =>
    talking({ voices: [stops('Il te'), () => Stream.succeed(answered({ text: 'Oui.' }))] }, (calls) =>
      Effect.gen(function* () {
        yield* ask(one);
        yield* shows({ sheet: { status: 'writing', text: 'Il te' }, held: [one], open: one });
        yield* TestClock.adjust('299 seconds');
        yield* shows({ sheet: { status: 'writing' }, held: [one], open: one });
        expect(calls.hungUp).toBe(0);

        yield* TestClock.adjust('1 second');
        yield* shows({ sheet: { status: 'failed', code: 'ai_overloaded' }, held: [], open: null });
        yield* TestClock.adjust('1 second');
        yield* shown;
        expect(calls).toEqual({ asked: 1, hungUp: 1 });
        yield* ask(two);
        yield* shows({ held: [two], open: null });
      }),
    ),
  );

  it.effect('is hung up on within a second of being stopped, and costs nothing if it had not said a word', () =>
    talking({ voices: [silent] }, (calls) =>
      Effect.gen(function* () {
        const turns = yield* CoachTurn;
        yield* ask(one);
        yield* shows({ sheet: { status: 'thinking' }, held: [one] });
        yield* turns.send(CancelTurn.make({ turn: one })).pipe(asSam);
        yield* TestClock.adjust('1 second');
        yield* shows({ sheet: { status: 'cancelled', text: '' }, held: [], open: null });
        expect(calls.hungUp).toBe(1);
      }),
    ),
  );

  it.effect('costs the question once words of its answer were read', () =>
    talking({ voices: [stops('Il te reste 950')] }, () =>
      Effect.gen(function* () {
        const turns = yield* CoachTurn;
        yield* ask(one);
        yield* shown;
        yield* turns.send(CancelTurn.make({ turn: one })).pipe(asSam);
        yield* TestClock.adjust('1 second');
        yield* shows({ sheet: { status: 'cancelled', text: 'Il te reste 950' }, held: [one], open: null });
      }),
    ),
  );

  it.effect('is stopped by a clean slate, and the turn is forgotten', () =>
    talking({ voices: [silent] }, (calls) =>
      Effect.gen(function* () {
        const threads = yield* CoachThread;
        yield* ask(one);
        yield* shown;
        yield* threads.send(ClearThread.make({ person: sam })).pipe(asSam);
        yield* shown;
        yield* TestClock.adjust('1 second');
        yield* shows({ sheet: null, held: [], open: null });
        const thread = yield* (yield* Conversation).get(sam).pipe(Effect.orDie);
        expect(Option.getOrNull(thread)).toMatchObject({ turns: [] });
        const turn = yield* (yield* CoachTurn).get(one);
        expect(turn).toEqual({ _tag: 'New' });
        expect(calls.hungUp).toBe(1);
      }),
    ),
  );

  it.effect('gives back the analysis of a meal it was still reading', () => {
    const logs = () =>
      Stream.fromEffect(
        CoachActions.pipe(
          Effect.flatMap((actions) => actions.logMeal({ description: 'un café au lait' }, 'call-1')),
          Effect.orDie,
          Effect.as(answered({ text: 'Noté.' })),
        ),
      );
    return talking({ voices: [logs], reader: { text: () => Effect.never } }, () =>
      Effect.gen(function* () {
        const turns = yield* CoachTurn;
        yield* ask(one);
        yield* shows({ held: [`${one}/call-1`, one] });
        yield* turns.send(CancelTurn.make({ turn: one })).pipe(asSam);
        yield* TestClock.adjust('1 second');
        yield* shows({ held: [], meals: [] });
      }),
    );
  });
});

describe('a run that dies', () => {
  it.effect('is begun again, and what it had written goes', () =>
    talking(
      {
        voices: [
          () => Stream.concat(Stream.succeed(wrote('Il te')), dies()),
          () => Stream.fromIterable([wrote('Tu as '), answered({ text: 'Tu as de la marge.' })]),
        ],
      },
      (calls) =>
        Effect.gen(function* () {
          yield* ask(one);
          yield* shows({ sheet: { status: 'answered', text: 'Tu as de la marge.' }, held: [one], open: null });
          expect(calls.asked).toBe(2);
        }),
    ),
  );

  it.effect('asks the model twice at most, then gives the question back', () =>
    talking({ voices: [dies, dies] }, (calls) =>
      Effect.gen(function* () {
        yield* ask(one);
        yield* shows({ sheet: { status: 'failed', code: 'ai_failed' }, held: [], open: null });
        expect(calls.asked).toBe(2);
      }),
    ),
  );

  it.effect('after a gesture, says what was done rather than ask again and log it twice', () => {
    const logsThenDies = () =>
      Stream.fromEffect(
        CoachActions.pipe(
          Effect.flatMap((actions) => actions.logMeal({ description: 'un café au lait' }, 'call-1')),
          Effect.orDie,
          Effect.andThen(Effect.die('the host went away')),
        ),
      );
    return talking({ voices: [logsThenDies], reader: { text: () => Effect.succeed(cafe) } }, (calls) =>
      Effect.gen(function* () {
        yield* ask(one);
        yield* shows({
          sheet: { status: 'answered', text: 'Café au lait noté, 90 kcal.', meals: [{ title: 'Café au lait' }] },
          meals: ['Café au lait'],
          held: [`${one}/call-1`, one],
        });
        expect(calls.asked).toBe(1);
      }),
    );
  });
});
