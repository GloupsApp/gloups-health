import * as Domain from '@alchemy.run/domain';
import { Story } from '@alchemy.run/domain/Story';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Stream from 'effect/Stream';

import { Account } from '../src/Account/Account.aggregate.ts';
import { Me, MeLive } from '../src/Account/Me.view.ts';
import { QuestionReserved } from '../src/Account/QuestionReserved.event.ts';
import { CoachActions } from '../src/Ai/CoachActions.ts';
import { type CoachEvent, type CoachRequest, CoachVoice } from '../src/Ai/CoachVoice.ts';
import type { Estimated } from '../src/Ai/Estimation.ts';
import type { AiFailure } from '../src/Ai/Failure.ts';
import { MealReader } from '../src/Ai/MealReader.ts';
import { Body } from '../src/Body/Body.aggregate.ts';
import { AnsweringCoach, AnsweringCoachLive } from '../src/Coach/AnsweringCoach.policy.ts';
import { AskCoach, CoachAsked, TurnOpened } from '../src/Coach/AskCoach.command.ts';
import { AskingCoach } from '../src/Coach/AskingCoach.decision.ts';
import { AnswerBegan } from '../src/Coach/BeginAnswer.command.ts';
import { ClearingThread, ClearingThreadLive } from '../src/Coach/ClearingThread.policy.ts';
import { CoachThread } from '../src/Coach/CoachThread.aggregate.ts';
import { CoachTurn } from '../src/Coach/CoachTurn.aggregate.ts';
import { CoachTurnSheet, CoachTurnSheetLive } from '../src/Coach/CoachTurnSheet.view.ts';
import { Conversation, ConversationLive } from '../src/Coach/Conversation.view.ts';
import { DeleteTurn } from '../src/Coach/DeleteTurn.rewrite.ts';
import { TurnEnded } from '../src/Coach/EndTurn.command.ts';
import { TurnAnswered } from '../src/Coach/FinishTurn.command.ts';
import { ForgetTurns, ForgetTurnsLive } from '../src/Coach/ForgetTurns.saga.ts';
import { KeepingCoachGesture } from '../src/Coach/KeepingCoachGesture.decision.ts';
import { NotingPlate } from '../src/Coach/NotingPlate.decision.ts';
import { ReservingCoachAnalysis } from '../src/Coach/ReservingCoachAnalysis.decision.ts';
import { SettingLever } from '../src/Coach/SettingLever.decision.ts';
import { SettlingTurn, SettlingTurnLive } from '../src/Coach/SettlingTurn.policy.ts';
import { type TurnId, turnOf } from '../src/Coach/Turn.id.ts';
import { AskingEstimate } from '../src/Day/AskingEstimate.decision.ts';
import { Day } from '../src/Day/Day.aggregate.ts';
import { DaySheet, DaySheetLive } from '../src/Day/DaySheet.view.ts';
import { MovingMeal } from '../src/Day/MovingMeal.decision.ts';
import { Habits, HabitsLive } from '../src/Journal/Habits.view.ts';
import { MonthBook, MonthBookLive } from '../src/Journal/MonthBook.view.ts';
import { PhotoStore } from '../src/PhotoStore.external.ts';
import { sam } from './Day.fixtures.ts';

export class Coaching extends Domain.Model('Coaching', {
  aggregates: [Account, Body, Day, CoachTurn, CoachThread],
  decisions: [
    AskingCoach,
    ReservingCoachAnalysis,
    KeepingCoachGesture,
    SettingLever,
    NotingPlate,
    AskingEstimate,
    MovingMeal,
  ],
  views: [Me, DaySheet, MonthBook, Habits, CoachTurnSheet, Conversation],
  policies: [AnsweringCoach, SettlingTurn, ClearingThread],
  sagas: [ForgetTurns],
  rewrites: [DeleteTurn],
}) {}

type Voice = Stream.Stream<CoachEvent, AiFailure, CoachActions>;

/** What the model says and does this time. What a gesture answers is for it to use. */
export interface Script {
  readonly voice?: (request: CoachRequest) => Voice;
  readonly reader?: Partial<MealReader['Service']>;
}

export const wrote = (text: string): CoachEvent => ({ _tag: 'Wrote', text });
export const answered = (
  answer: { readonly text: string } & Partial<Extract<CoachEvent, { readonly _tag: 'Answered' }>>,
): CoachEvent => ({ _tag: 'Answered', meals: [], lever: null, plate: null, ...answer });

/** Says this, whatever is asked. */
export const says = (...events: readonly CoachEvent[]) => (): Voice => Stream.fromIterable(events);

/** Does this with the journal, then says how it went. */
export const does =
  <E>(gesture: (actions: CoachActions['Service']) => Effect.Effect<string, E>) =>
  (): Voice =>
    Stream.fromEffect(
      CoachActions.pipe(
        Effect.flatMap(gesture),
        Effect.orDie,
        Effect.map((text) => answered({ text })),
      ),
    );

const silent: MealReader['Service'] = {
  remembered: () => Effect.succeedNone,
  text: () => Effect.die('nobody was to read a sentence'),
  photo: () => Stream.die('nobody was to read a photo'),
  foods: () => Effect.die('nobody was to read foods'),
  correction: () => Effect.die('nobody was to correct a meal'),
};

/** The model, as scripted. */
export const scripted = ({ reader = {}, voice = says(answered({ text: 'Oui.' })) }: Script) =>
  Layer.mergeAll(
    Layer.succeed(CoachVoice, CoachVoice.of({ answer: voice })),
    Layer.succeed(MealReader, MealReader.of({ ...silent, ...reader })),
  );

const besidesSagas = Layer.mergeAll(
  MeLive,
  DaySheetLive,
  MonthBookLive,
  HabitsLive,
  CoachTurnSheetLive,
  ConversationLive,
  SettlingTurnLive,
  ClearingThreadLive,
);
/** All the model needs but `AnsweringCoach`, whose deadline a test chooses. */
export const besides = Layer.merge(besidesSagas, ForgetTurnsLive);

interface Told extends Script {
  readonly forgetTurns?: typeof ForgetTurnsLive;
}

export const coach = ({ forgetTurns = ForgetTurnsLive, ...script }: Told = {}) =>
  Story.make(Coaching, {
    layer: Layer.mergeAll(besidesSagas, forgetTurns, AnsweringCoachLive).pipe(Layer.provide(scripted(script))),
    stub: [PhotoStore],
  });

export const one = turnOf(sam, 'one');
export const two = turnOf(sam, 'two');

export const question = (turn: TurnId) => AskCoach.make({ turn, message: 'Que manger ?', language: 'fr' });
export const ask = (turn: TurnId) => Story.when(question(turn));
/** Asks something in particular. */
export const asks = (asking: { readonly turn: TurnId; readonly message: string }) =>
  Story.when(AskCoach.make({ ...asking, language: 'fr' }));
export const began = (attempt = 1) => AnswerBegan.make({ attempt });
export const asked = (message = 'Que manger ?') => CoachAsked.make({ message, language: 'fr' });
export const said = (answer: { readonly text: string } & Partial<Omit<TurnAnswered, '_tag'>>) =>
  TurnAnswered.make({ lever: null, plate: null, unspent: [], ...answer });

/** The question of the week set aside for a turn. */
export const reserved = (turn: TurnId) => QuestionReserved.make({ runId: turn, week: '2026-12-21' });
/** A turn that opens and ends, as the thread keeps it. */
export const wentBy = (turn: TurnId) => [TurnOpened.make({ turn }), TurnEnded.make({ turn })] as const;

/** Un café au lait, as the model reads it. */
export const cafe: Estimated = {
  model: 'a-model',
  estimation: {
    title: 'Café au lait',
    mealType: 'snack',
    items: [
      {
        name: 'Café au lait',
        quantity: 200,
        unit: 'ml',
        grams: 200,
        ciqualCode: null,
        hidden: false,
        kcal: 90,
        proteinG: 4,
        carbG: 8,
        fatG: 4,
        fiberG: 1.2,
        alcoholG: 0,
        alternatives: [],
        confidence: 0.8,
      },
    ],
    uncertainty: 0.12,
    notFood: false,
    scale: '',
  },
};
