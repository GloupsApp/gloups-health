import { AiProviderError, type AgentError } from '../src/ai/errors';
import { Array as Arr, Effect, Option, String as Str } from 'effect';
import type { Agent, AgentAnswer, AgentConversation, AgentConversationEvent, AgentRequest } from '../src/ai/agent';
import type { Estimation } from '@gloups/contracts';
import type { Language } from '../src/shared/domain/language';
import { toJson } from '../src/shared/domain/json';

type AgentService = Agent['Service'];

/**
 * Stands in for the model in the end to end runs: the same methods, answering
 * from a script rather than from a provider.
 */
export class AgentStub implements AgentService {
  calls = 0;
  failNext = false;
  streamDelayMs = 0;
  beforeConversation: Effect.Effect<void> = Effect.void;
  lastPrompt = '';
  lastImage: { base64: string; mediaType: string } | undefined = undefined;
  /** The language each call was asked to answer in, in call order. */
  languages: Language[] = [];
  /** What the next estimation should return; the coach reads its own script. */
  next: Estimation | null = null;
  readonly model = 'claude-haiku-5-5';

  /** What the coach should answer, and which of its tools to run on the way. */
  reply = 'Rien à ajouter.';
  toolCalls: { name: string; input: Record<string, unknown> }[] = [];
  seen: string[] = [];
  /** What each tool handed back, in call order. */
  results: unknown[] = [];

  available(): boolean {
    return true;
  }

  run<T>(request: AgentRequest): Effect.Effect<AgentAnswer<T>, AgentError> {
    return Effect.gen({ self: this }, function* () {
      this.calls += 1;
      this.lastPrompt = request.text;
      this.lastImage = request.image;
      this.languages.push(request.language);

      if (this.failNext) {
        this.failNext = false;
        return yield* AiProviderError.make({ cause: undefined, message: 'model_unavailable' });
      }

      return { parsed: this.next as T, model: this.model };
    });
  }

  stream<T, E = never, R = never>(
    request: AgentRequest,
    emit: (delta: string) => Effect.Effect<void, E, R>,
  ): Effect.Effect<AgentAnswer<T>, AgentError | E, R> {
    return Effect.gen({ self: this }, function* () {
      this.calls += 1;
      this.lastPrompt = request.text;
      this.languages.push(request.language);

      if (this.failNext) {
        this.failNext = false;
        return yield* AiProviderError.make({ cause: undefined, message: 'model_unavailable' });
      }

      const json = yield* toJson(this.next);
      for (let at = 0; at < json.length; at += 24) {
        if (at > 0 && this.streamDelayMs > 0) yield* Effect.sleep(this.streamDelayMs);
        yield* emit(Str.slice(json, at, at + 24));
      }
      return { parsed: this.next as T, model: this.model };
    });
  }

  /**
   * The agent owns the tool loop, so the stub runs whichever tools the
   * test asked for and then answers, which is the shape the coach sees.
   */
  converse<E, R>(
    request: AgentConversation,
    emit: (event: AgentConversationEvent) => Effect.Effect<void, E, R>,
  ): Effect.Effect<{ text: string; model: string }, AgentError | E, R> {
    return Effect.gen({ self: this }, function* () {
      this.calls += 1;
      this.lastPrompt = request.text;
      this.languages.push(request.language);

      yield* this.beforeConversation;
      for (const call of this.toolCalls) {
        const found = Arr.findFirst(request.tools, (candidate) => candidate.name === call.name);
        if (Option.isNone(found)) continue;
        yield* emit({ tool: call.name });
        this.seen.push(call.name);
        const result = yield* found.value
          .handler(call.input)
          .pipe(Effect.mapError((cause) => AiProviderError.make({ cause, message: 'Tool call failed' })));
        this.results.push(result);
      }

      for (let at = 0; at < this.reply.length; at += 12) {
        yield* emit(Str.slice(this.reply, at, at + 12));
      }

      return { text: this.reply, model: this.model };
    });
  }
}
