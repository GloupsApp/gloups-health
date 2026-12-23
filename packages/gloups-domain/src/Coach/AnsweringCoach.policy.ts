import * as Domain from '@alchemy.run/domain';
import * as Arr from 'effect/Array';
import * as DateTime from 'effect/DateTime';
import type * as Duration from 'effect/Duration';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';
import * as Stream from 'effect/Stream';

import { Account } from '../Account/Account.aggregate.ts';
import { CoachActions } from '../Ai/CoachActions.ts';
import { type CoachEvent, CoachVoice } from '../Ai/CoachVoice.ts';
import { personOf } from '../owned.ts';
import { CoachAsked } from './AskCoach.command.ts';
import { BeginAnswer } from './BeginAnswer.command.ts';
import { makeCoachJournal } from './CoachJournal.ts';
import { CoachThread } from './CoachThread.aggregate.ts';
import { CoachTurn } from './CoachTurn.aggregate.ts';
import { isWriting } from './CoachTurn.state.ts';
import { Conversation } from './Conversation.view.ts';
import { ExpireTurn } from './ExpireTurn.command.ts';
import { FailTurn } from './FailTurn.command.ts';
import { FinishTurn } from './FinishTurn.command.ts';
import { makeGestures } from './gestures.ts';
import { replyOfMeals } from './reply.ts';
import { RestartAnswer } from './RestartAnswer.command.ts';
import { pastMessages, readSituation } from './situation.ts';
import { UseTool } from './UseTool.command.ts';
import { WriteAnswer } from './WriteAnswer.command.ts';

/** A run that keeps dying must not keep paying for the same question. */
const MAX_RUNS = 2;

/**
 * Answers a question with the model, whether anyone watches or not.
 *
 * It is delivered at least once, and the model never writes the same thing
 * twice, so each delivery is a run of its own: it takes the turn, names its
 * commands after itself, and what an earlier one still sends is refused.
 */
export class AnsweringCoach extends Domain.Policy('AnsweringCoach', { from: CoachTurn, on: [CoachAsked] }) {}

/** The policy, and how long after the question a turn is over, whatever became of its answer. */
export const answeringCoach = (deadline: Duration.Input) =>
  AnsweringCoach.toLayer(
    Effect.gen(function* () {
      const accounts = yield* Account;
      const turns = yield* CoachTurn;
      const threads = yield* CoachThread;
      const conversations = yield* Conversation;
      const voice = yield* CoachVoice;
      const journalOf = yield* makeCoachJournal;
      const gesturesOf = yield* makeGestures;

      return Effect.fn(function* ({ envelope, event: { language, message: question }, source }) {
        const turn = source.id;
        const person = personOf(turn);
        const before = yield* turns.get(source);
        if (before._tag !== 'Open') return;

        const at = DateTime.addDuration(envelope.at, deadline);
        yield* turns.schedule(ExpireTurn.make({ turn }), { at, commandId: `${turn}:deadline` });

        const attempt = before.attempt + 1;
        let sent = 0;
        const named = () => ({ commandId: `${turn}:${attempt}:${sent++}` });
        const fail = (code: FailTurn['code']) => turns.send(FailTurn.make({ turn, attempt, code }), named());
        const record = (happened: CoachEvent) => {
          switch (happened._tag) {
            case 'Restarted':
              return turns.send(RestartAnswer.make({ turn, attempt }), named());
            case 'Wrote':
              return turns.send(WriteAnswer.make({ turn, attempt, text: happened.text }), named());
            case 'Working':
              return turns.send(UseTool.make({ turn, attempt, tool: happened.tool }), named());
            case 'Answered': {
              const { lever, plate, text } = happened;
              return turns.send(FinishTurn.make({ turn, attempt, text, lever, plate }), named());
            }
          }
        };

        const answer = Effect.gen(function* () {
          // The run before died after a gesture. Asked again, the model could make it twice: the turn says what was done.
          if (Arr.isReadonlyArrayNonEmpty(before.touched)) {
            const text = replyOfMeals({ meals: Arr.map(before.touched, ({ meal }) => meal), language });
            return yield* turns.send(FinishTurn.make({ turn, attempt, text, lever: null, plate: null }), named());
          }
          if (attempt > MAX_RUNS) return yield* fail('ai_failed');

          const [{ kitchen }, { lever }, conversation] = yield* Effect.all(
            [
              accounts.get(Account.ref(person)),
              threads.get(CoachThread.ref(person)),
              conversations.get(person).pipe(Effect.orDie),
            ],
            { concurrency: 'unbounded' },
          );
          const journal = journalOf({ person, now: DateTime.toEpochMillis(envelope.at) });
          const situation = yield* readSituation(journal, { kitchen, lever });
          const thread = Option.match(conversation, { onNone: () => [], onSome: pastMessages });
          const gestures = yield* gesturesOf({ journal, turn, attempt, language });
          return yield* voice.answer({ person, language, question, thread, situation }).pipe(
            Stream.runForEach(record),
            Effect.provideService(CoachActions, gestures),
            Effect.catchTag('AiFailure', ({ code }) => fail(code)),
          );
        });
        // A model that thinks in silence writes nothing the turn could refuse, so the turn is looked at too.
        const isOver = Effect.gen(function* () {
          while (isWriting({ turn: yield* turns.get(source), attempt })) yield* Effect.sleep('1 second');
        });

        yield* turns.send(BeginAnswer.make({ turn, attempt }), named()).pipe(
          Effect.andThen(Effect.raceFirst(answer, isOver)),
          Effect.catchTags({ TurnClosed: () => Effect.void, CommandIdReused: Effect.die }),
        );
      });
    }),
  );

export const AnsweringCoachLive = answeringCoach('5 minutes');
