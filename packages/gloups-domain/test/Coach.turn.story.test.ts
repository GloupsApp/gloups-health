import { Story } from '@alchemy.run/domain/Story';
import { describe, expect, it } from '@effect/vitest';
import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Schema from 'effect/Schema';
import * as Stream from 'effect/Stream';
import * as Str from 'effect/String';

import { Account } from '../src/Account/Account.aggregate.ts';
import { QuestionReserved } from '../src/Account/QuestionReserved.event.ts';
import { QuotaExhausted } from '../src/Account/QuotaExhausted.rejection.ts';
import { PlanStarted } from '../src/Account/RecordStoreEvent.command.ts';
import { QuestionReturned } from '../src/Account/ReturnAllowance.command.ts';
import { KitchenSet } from '../src/Account/ChangeKitchen.command.ts';
import type { CoachRequest } from '../src/Ai/CoachVoice.ts';
import { AiFailure } from '../src/Ai/Failure.ts';
import { Body } from '../src/Body/Body.aggregate.ts';
import { ProfileSaved } from '../src/Body/SaveProfile.command.ts';
import { HealthSynced } from '../src/Body/SyncHealth.command.ts';
import { AskCoach, TurnOpened } from '../src/Coach/AskCoach.command.ts';
import { BeginAnswer } from '../src/Coach/BeginAnswer.command.ts';
import { CancelTurn, TurnCancelled } from '../src/Coach/CancelTurn.command.ts';
import { ClearThread, ThreadCleared } from '../src/Coach/ClearThread.command.ts';
import { CoachThread } from '../src/Coach/CoachThread.aggregate.ts';
import { CoachTurn } from '../src/Coach/CoachTurn.aggregate.ts';
import { CoachTurnSheet } from '../src/Coach/CoachTurnSheet.view.ts';
import { Conversation } from '../src/Coach/Conversation.view.ts';
import { EndTurn, TurnEnded } from '../src/Coach/EndTurn.command.ts';
import { ExpireTurn } from '../src/Coach/ExpireTurn.command.ts';
import { FailTurn, TurnFailed } from '../src/Coach/FailTurn.command.ts';
import { FinishTurn } from '../src/Coach/FinishTurn.command.ts';
import { ForgetTurns, ForgetTurnsLive } from '../src/Coach/ForgetTurns.saga.ts';
import { AnswerRestarted, RestartAnswer } from '../src/Coach/RestartAnswer.command.ts';
import { LeverSet } from '../src/Coach/SetLever.command.ts';
import { TurnsStruck } from '../src/Coach/StrikeTurns.command.ts';
import { isTurnId, turnOf } from '../src/Coach/Turn.id.ts';
import { TurnClosed } from '../src/Coach/TurnClosed.rejection.ts';
import { TurnOpen } from '../src/Coach/TurnOpen.rejection.ts';
import { ToolUsed, UseTool } from '../src/Coach/UseTool.command.ts';
import { AnswerWritten, WriteAnswer } from '../src/Coach/WriteAnswer.command.ts';
import { Day } from '../src/Day/Day.aggregate.ts';
import { dayOf } from '../src/Day/Day.id.ts';
import { NotYours } from '../src/NotYours.rejection.ts';
import { DAY_MS } from '../src/rules/calendar.ts';
import { DEFAULT_KITCHEN } from '../src/rules/kitchen.ts';
import type { Lever } from '../src/rules/lever.ts';
import type { Profile } from '../src/rules/profile.ts';
import {
  answered,
  ask,
  asked,
  asks,
  began,
  coach,
  does,
  one,
  reserved,
  said,
  says,
  two,
  wentBy,
  wrote,
} from './Coach.fixtures.ts';
import { alex, asAlex, asSam, noon, onStoryTime, sam } from './Day.fixtures.ts';
import { eaten } from './Journal.fixtures.ts';

const turn = CoachTurn.ref(one);
const next = CoachTurn.ref(two);
const thread = CoachThread.ref(sam);
const account = Account.ref(sam);
const start = [Story.clock(noon), asSam] as const;
const lever: Lever = { weekOf: '2026-12-21', title: '90 g de protéines par jour', kind: 'protein', target: 90 };

/** Ten questions already asked this week. */
const spent = Story.given(account, ...Arr.makeBy(10, (index) => reserved(turnOf(sam, `q${index}`))));

describe('AskCoach', () => {
  it.effect('has the question answered, in pieces, then whole, and keeps both sides', () =>
    coach({ voice: says(wrote('Il te '), wrote('reste 950.'), answered({ text: 'Il te reste 950.' })) })(
      ...start,
      ask(one),
      Story.then(
        turn,
        asked(),
        began(),
        AnswerWritten.make({ text: 'Il te ' }),
        AnswerWritten.make({ text: 'reste 950.' }),
        said({ text: 'Il te reste 950.' }),
      ),
      Story.then(account, reserved(one)),
      Story.then(thread, ...wentBy(one)),
      Story.view(CoachTurnSheet, turn, { question: 'Que manger ?', status: 'answered', text: 'Il te reste 950.' }),
      Story.view(Conversation, sam, {
        lever: null,
        turns: [
          {
            id: one,
            askedAt: noon,
            question: 'Que manger ?',
            status: 'answered',
            text: 'Il te reste 950.',
            code: null,
            meals: [],
            plate: null,
          },
        ],
      }),
      // The deadline passes on a turn that is over.
      Story.advance('5 minutes'),
      Story.then(turn),
    ),
  );

  it.effect('withdraws what was said before a tool, and says what the coach is at', () =>
    coach({
      voice: says(
        wrote('Je regarde.'),
        { _tag: 'Restarted' },
        { _tag: 'Working', tool: 'read_days' },
        answered({ text: 'Tu es régulier.' }),
      ),
    })(
      ...start,
      ask(one),
      Story.then(
        turn,
        asked(),
        began(),
        AnswerWritten.make({ text: 'Je regarde.' }),
        AnswerRestarted.make(),
        ToolUsed.make({ tool: 'read_days' }),
        said({ text: 'Tu es régulier.' }),
      ),
      Story.then(account, reserved(one)),
      Story.then(thread, ...wentBy(one)),
    ),
  );

  it.effect('gives the question back when no answer came, and says why', () =>
    coach({ voice: () => Stream.fail(AiFailure.make({ code: 'ai_rate_limited' })) })(
      ...start,
      ask(one),
      Story.then(turn, asked(), began(), TurnFailed.make({ code: 'ai_rate_limited', unspent: [one] })),
      Story.then(account, reserved(one), QuestionReturned.make({ runId: one, wasted: false })),
      Story.then(thread, ...wentBy(one)),
      Story.view(CoachTurnSheet, turn, { status: 'failed', code: 'ai_rate_limited' }),
      Story.view(Conversation, sam, ({ turns }) =>
        expect(turns).toMatchObject([{ status: 'failed', code: 'ai_rate_limited', text: '' }]),
      ),
    ),
  );

  it.effect('costs one question of the week however often it is sent, and never a second one', () =>
    coach()(
      ...start,
      ask(one),
      Story.then(turn, asked(), began(), said({ text: 'Oui.' })),
      Story.then(account, reserved(one)),
      Story.then(thread, ...wentBy(one)),
      ask(one),
      Story.then(turn),
      asks({ turn: one, message: 'Une autre question sous le même nom ?' }),
      Story.then(turn),
    ),
  );

  it.effect('answers nothing under the name of a turn that was cleared: it would be free', () =>
    coach()(
      ...start,
      Story.given(account, reserved(one)),
      ask(one),
      Story.then(turn),
      Story.then(thread),
    ),
  );

  it.effect('is refused once the ten of the week are spent, until Monday', () =>
    coach()(
      ...start,
      spent,
      ask(one),
      Story.rejected(QuotaExhausted.make({ resetsAt: Date.UTC(2026, 11, 28) })),
      Story.clock(Date.UTC(2026, 11, 28)),
      ask(one),
      Story.then(turn, asked(), began(), said({ text: 'Oui.' })),
      Story.then(account, QuestionReserved.make({ runId: one, week: '2026-12-28' })),
      Story.then(thread, ...wentBy(one)),
    ),
  );

  it.effect('is not counted for someone who pays', () =>
    coach({ voice: () => Stream.fail(AiFailure.make({ code: 'ai_failed' })) })(
      ...start,
      Story.given(account, PlanStarted.make({ product: 'yearly', paidUntil: null, saidAt: noon })),
      ask(one),
      Story.then(turn, asked(), began(), TurnFailed.make({ code: 'ai_failed', unspent: [one] })),
      Story.then(thread, ...wentBy(one)),
      Story.then(account),
    ),
  );

  it.effect('waits for the turn before to be over', () =>
    coach()(
      ...start,
      Story.given(thread, TurnOpened.make({ turn: one })),
      ask(two),
      Story.rejected(TurnOpen.make()),
    ),
  );

  it.effect('is nobody else’s to send, nor under a name nothing would find again', () =>
    coach()(
      Story.clock(noon),
      asAlex,
      ask(one),
      Story.rejected(NotYours.make()),
      ask(turnOf(alex, '')),
      Story.rejected(NotYours.make()),
      // It could be the name of an analysis, which would be given back in its place.
      ask(turnOf(alex, '2026-12-21/r-1')),
      Story.rejected(NotYours.make()),
    ),
  );

  it('takes a question of 2 to 500 characters', () => {
    const { message } = AskCoach.fields;
    expect(Schema.is(message)('')).toBe(false);
    expect(Schema.is(message)('a')).toBe(false);
    expect(Schema.is(message)('ok')).toBe(true);
    expect(Schema.is(message)(Str.repeat('x', 500))).toBe(true);
    expect(Schema.is(message)(Str.repeat('x', 501))).toBe(false);
  });

  it('takes a turn named in letters, digits and dashes, no longer than its meals allow', () => {
    expect(isTurnId('sam.0193c2a5-7b1e-7000-8000-000000000001')).toBe(true);
    expect(isTurnId(`sam.${Str.repeat('x', 40)}`)).toBe(true);
    expect(isTurnId(`sam.${Str.repeat('x', 41)}`)).toBe(false);
    expect(isTurnId('sam')).toBe(false);
    expect(isTurnId('.one')).toBe(false);
    expect(isTurnId('sam.a.b')).toBe(false);
    expect(isTurnId('sam.a_b')).toBe(false);
    expect(isTurnId('sam.one\n')).toBe(false);
  });
});

describe('what the coach is told', () => {
  /** The coach, and what it was asked last. */
  const listening = (text = 'Oui.') => {
    const heard: CoachRequest[] = [];
    const story = coach({
      voice: (request) => {
        heard.push(request);
        return Stream.succeed(answered({ text }));
      },
    });
    const last = () => heard[heard.length - 1];
    return { story, last };
  };
  const profile: Profile = {
    sex: 'female',
    birthYear: 1990,
    heightCm: 168,
    weightKg: 75,
    activityLevel: 'light',
    goal: 'lose',
    rateKgPerWeek: 0.25,
    targetWeightKg: 68,
    timeZone: 'Pacific/Auckland',
    expecting: true,
    skippedMoments: ['breakfast'],
  };
  const settled = (message?: string) => [
    Story.then(turn, asked(message), began(), said({ text: 'Oui.' })),
    Story.then(account, reserved(one)),
    Story.then(thread, ...wentBy(one)),
  ];

  it.effect('is where the person stands, on their clock', () => {
    const { last, story } = listening();
    const old = Date.UTC(2024, 11, 20);
    const recent = Date.UTC(2024, 11, 22);
    const kitchen = { ...DEFAULT_KITCHEN, diet: 'vegetarian' } as const;
    // Past midnight in Auckland, where it is the 22nd already.
    const late = Date.UTC(2026, 11, 21, 12);
    return story(
      Story.clock(noon - DAY_MS),
      Story.given(
        Body.ref(sam),
        ProfileSaved.make({ profile }),
        HealthSynced.make({
          weights: [
            { at: noon - DAY_MS, kg: 75 },
            { at: old, kg: 82 },
            { at: recent, kg: 80 },
          ],
          activity: [],
        }),
      ),
      Story.given(account, KitchenSet.make({ kitchen })),
      Story.given(thread, LeverSet.make({ lever })),
      Story.given(Day.ref(dayOf(sam, '2026-12-21')), ...eaten({ id: 'm-1', eatenAt: noon - DAY_MS / 2 })),
      Story.given(Day.ref(dayOf(sam, '2026-12-22')), ...eaten({ id: 'm-2', eatenAt: late, title: 'Soupe' })),
      Story.clock(late),
      asSam,
      ask(one),
      ...settled(),
      Story.state(turn, () => {
        const request = last();
        expect(request).toMatchObject({ person: sam, language: 'fr', question: 'Que manger ?', thread: [] });
        expect(request?.situation).toMatchObject({
          now: late,
          goal: 'lose',
          day: { meals: [{ id: 'm-2', title: 'Soupe' }] },
          kitchen,
          lever,
          skippedMoments: ['breakfast'],
          expecting: true,
          // The older one is out of the 24 months, and they come oldest first.
          weighIns: [{ at: recent }, { at: noon - DAY_MS }],
          record: { timeZone: 'Pacific/Auckland', meals: [{ title: 'Soupe' }, { title: 'Rice' }] },
        });
        const month = request?.situation.progress.month ?? [];
        expect(Arr.map(Arr.takeRight(month, 2), ({ consumedKcal, date }) => ({ date, consumedKcal }))).toEqual([
          { date: '2026-12-21', consumedKcal: 180 },
          { date: '2026-12-22', consumedKcal: 180 },
        ]);
      }),
    );
  });

  it.effect('is enough for someone nobody knows anything of', () => {
    const { last, story } = listening();
    return story(
      ...start,
      ask(one),
      ...settled(),
      Story.state(turn, () =>
        expect(last()?.situation).toMatchObject({
          goal: 'maintain',
          kitchen: DEFAULT_KITCHEN,
          lever: null,
          skippedMoments: [],
          expecting: false,
          weighIns: [],
          record: { timeZone: 'Europe/Paris', meals: [], fixes: [], corrections: [] },
        }),
      ),
    );
  });

  it.effect('is what was said before, latest first, without the turns that said and did nothing', () => {
    const { last, story } = listening();
    const failed = turnOf(sam, 'failed');
    const stopped = turnOf(sam, 'stopped');
    return story(
      ...start,
      Story.given(CoachTurn.ref(stopped), asked('Et hier ?'), TurnCancelled.make({ text: 'Hier tu', unspent: [] })),
      Story.advance('1 minute'),
      Story.given(CoachTurn.ref(failed), asked('Allô ?'), TurnFailed.make({ code: 'ai_failed', unspent: [] })),
      Story.advance('1 minute'),
      Story.given(next, asked("J'ai quoi comme marge ?"), said({ text: 'Il te reste 950.' })),
      Story.advance('1 minute'),
      asks({ turn: one, message: "et si j'en reprends ?" }),
      ...settled("et si j'en reprends ?"),
      Story.state(turn, () =>
        expect(last()?.thread).toEqual([
          { role: 'assistant', content: 'Il te reste 950.', meals: [] },
          { role: 'user', content: "J'ai quoi comme marge ?", meals: [] },
          { role: 'assistant', content: 'Hier tu', meals: [] },
          { role: 'user', content: 'Et hier ?', meals: [] },
        ]),
      ),
    );
  });

  it.effect('is ten messages at most, of a conversation that shows its latest 25 turns in order', () => {
    const { last, story } = listening();
    const past = Arr.makeBy(30, (index) =>
      Story.given(CoachTurn.ref(turnOf(sam, `t${index}`)), asked(`question ${index}`), said({ text: `réponse ${index}` })),
    );
    // All at the same instant: the order they came in is the only one there is.
    return story(
      ...start,
      ...past,
      Story.view(Conversation, sam, ({ turns }) => {
        expect(turns).toHaveLength(25);
        expect(Arr.map(turns, ({ text }) => text)).toEqual(Arr.makeBy(25, (back) => `réponse ${29 - back}`));
      }),
      ask(one),
      ...settled(),
      Story.state(turn, () => {
        const said = last()?.thread ?? [];
        expect(said).toHaveLength(10);
        expect(said[0]).toMatchObject({ role: 'assistant', content: 'réponse 29' });
        expect(said[9]).toMatchObject({ role: 'user', content: 'question 25' });
      }),
    );
  });
});

describe('the week’s lever', () => {
  it.effect('is set for the week they are in, shown on the thread, and told to the next turn', () => {
    const heard: (Lever | null)[] = [];
    const sets = does((actions) =>
      Effect.map(
        actions.setLever({ title: lever.title, kind: 'protein', target: 89.6 }, 'call-1'),
        ({ target, weekOf }) => `${weekOf} ${target}`,
      ),
    );
    return coach({
      voice: (request) => {
        heard.push(request.situation.lever);
        return request.question === 'ok' ? sets() : Stream.succeed(answered({ text: 'Tu tiens bon.' }));
      },
    })(
      ...start,
      asks({ turn: one, message: 'ok' }),
      Story.then(turn, asked('ok'), began(), said({ text: '2026-12-21 90' })),
      Story.then(account, reserved(one)),
      Story.then(thread, TurnOpened.make({ turn: one }), LeverSet.make({ lever }), wentBy(one)[1]),
      Story.view(Conversation, sam, { lever }),
      ask(two),
      Story.then(next, asked(), began(), said({ text: 'Tu tiens bon.' })),
      Story.then(account, reserved(two)),
      Story.then(thread, ...wentBy(two)),
      Story.state(next, () => expect(heard[heard.length - 1]).toEqual(lever)),
    );
  });
});

describe('ClearThread', () => {
  it.effect('forgets every turn, stops the one still open, and keeps the lever', () =>
    coach()(
      ...start,
      Story.given(next, asked('Avant ?'), said({ text: 'Oui.' })),
      Story.given(turn, asked(), began(), AnswerWritten.make({ text: 'Il' })),
      Story.given(account, reserved(two), reserved(one)),
      Story.given(thread, ...wentBy(two), TurnOpened.make({ turn: one }), LeverSet.make({ lever })),
      Story.when(ClearThread.make({ person: sam })),
      Story.then(thread, ThreadCleared.make({ turns: [one, two] }), TurnsStruck.make({ turns: [one, two] })),
      Story.saga(ForgetTurns, 'sam.5', { _tag: 'Completed', result: undefined }),
      Story.state(turn, { _tag: 'New' }),
      Story.state(next, { _tag: 'New' }),
      Story.view(CoachTurnSheet, turn, Story.none),
      Story.view(CoachTurnSheet, next, Story.none),
      Story.view(Conversation, sam, { turns: [], lever }),
      Story.state(thread, { turns: [], forgetting: [], open: null, lever }),
      // The next question starts from nothing.
      ask(turnOf(sam, 'three')),
      Story.then(CoachTurn.ref('sam.three'), asked(), began(), said({ text: 'Oui.' })),
      Story.then(account, reserved(turnOf(sam, 'three'))),
      Story.then(thread, ...wentBy(turnOf(sam, 'three'))),
    ),
  );

  it.effect('keeps the turns it could not delete within reach, and tries again until they are gone', () => {
    let refusals = 1;
    const away = Layer.effect(
      CoachTurn,
      CoachTurn.useSync((turns) => ({
        ...turns,
        rewrite: (...args: Parameters<typeof turns.rewrite>) =>
          Effect.suspend(() => (refusals-- > 0 ? Effect.die('out of reach') : turns.rewrite(...args))),
      })),
    );
    return coach({ forgetTurns: ForgetTurnsLive.pipe(Layer.provide(away)) })(
      ...start,
      Story.given(turn, asked(), said({ text: 'Oui.' })),
      Story.given(next, asked(), said({ text: 'Oui.' })),
      Story.given(thread, ...wentBy(two), ...wentBy(one)),
      Story.when(ClearThread.make({ person: sam })),
      Story.then(thread, ThreadCleared.make({ turns: [one, two] })),
      Story.saga(ForgetTurns, 'sam.5', { _tag: 'Running' }),
      Story.state(thread, { turns: [], forgetting: [one, two] }),
      Story.advance('1 second'),
      Story.saga(ForgetTurns, 'sam.5', { _tag: 'Completed', result: undefined }),
      Story.state(turn, { _tag: 'New' }),
      Story.state(next, { _tag: 'New' }),
      Story.then(thread, TurnsStruck.make({ turns: [one, two] })),
      Story.state(thread, { forgetting: [] }),
    ).pipe(onStoryTime);
  });

  it.effect('leaves the thread to the question asked since, when the end of a forgotten turn comes late', () =>
    coach()(
      ...start,
      Story.given(
        thread,
        TurnOpened.make({ turn: one }),
        ThreadCleared.make({ turns: [one] }),
        TurnOpened.make({ turn: two }),
      ),
      Story.when(EndTurn.make({ person: sam, turn: one })),
      Story.then(thread),
      Story.state(thread, { open: two }),
      Story.when(EndTurn.make({ person: sam, turn: two })),
      Story.then(thread, TurnEnded.make({ turn: two })),
    ),
  );

  it.effect('gives back the question of a turn that had not said a word', () =>
    coach()(
      ...start,
      Story.given(turn, asked(), began()),
      Story.given(account, reserved(one)),
      Story.given(thread, TurnOpened.make({ turn: one })),
      Story.when(ClearThread.make({ person: sam })),
      Story.then(thread, ThreadCleared.make({ turns: [one] }), TurnsStruck.make({ turns: [one] })),
      Story.then(account, QuestionReturned.make({ runId: one, wasted: true })),
      Story.state(turn, { _tag: 'New' }),
    ),
  );

  it.effect('has nothing to do on a thread that is empty, and is nobody else’s to send', () =>
    coach()(
      asSam,
      Story.when(ClearThread.make({ person: sam })),
      Story.then(thread),
      asAlex,
      Story.when(ClearThread.make({ person: sam })),
      Story.rejected(NotYours.make()),
    ),
  );
});

describe('CancelTurn', () => {
  it.effect('has nothing to stop once the turn is over, or before it began, and is nobody else’s to send', () =>
    coach()(
      ...start,
      Story.when(CancelTurn.make({ turn: one })),
      Story.then(turn),
      Story.given(turn, asked(), began(), said({ text: 'Oui.' })),
      Story.when(CancelTurn.make({ turn: one })),
      Story.then(turn),
      asAlex,
      Story.when(CancelTurn.make({ turn: one })),
      Story.rejected(NotYours.make()),
    ),
  );
});

describe('a turn that is over, or was taken by a later run', () => {
  const late = [
    WriteAnswer.make({ turn: one, attempt: 1, text: 'encore' }),
    RestartAnswer.make({ turn: one, attempt: 1 }),
    UseTool.make({ turn: one, attempt: 1, tool: 'log_meal' }),
    FinishTurn.make({ turn: one, attempt: 1, text: 'fin', lever: null, plate: null }),
    FailTurn.make({ turn: one, attempt: 1, code: 'ai_failed' }),
  ];
  const refused = Arr.flatMap(late, (command) => [Story.when(command), Story.rejected(TurnClosed.make())]);

  it.effect('takes nothing from the run before', () =>
    coach()(Story.given(turn, asked(), began(1), began(2)), ...refused, Story.state(turn, { attempt: 2, text: '' })),
  );

  it.effect('takes nothing more once it is over, not even its deadline', () =>
    coach()(
      Story.given(turn, asked(), began(1), said({ text: 'Oui.' })),
      ...refused,
      Story.when(BeginAnswer.make({ turn: one, attempt: 2 })),
      Story.rejected(TurnClosed.make()),
      Story.when(ExpireTurn.make({ turn: one })),
      Story.then(turn),
    ),
  );

  it.effect('goes to the next run and to no other', () =>
    coach()(
      Story.given(turn, asked(), began(1)),
      Story.when(BeginAnswer.make({ turn: one, attempt: 1 })),
      Story.rejected(TurnClosed.make()),
      Story.when(BeginAnswer.make({ turn: one, attempt: 3 })),
      Story.rejected(TurnClosed.make()),
      Story.when(BeginAnswer.make({ turn: one, attempt: 2 })),
      Story.then(turn, began(2)),
    ),
  );
});
