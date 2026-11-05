import { randomUUID } from 'node:crypto';
import { OpenAiClient, OpenAiLanguageModel } from '@effect/ai-openai-compat';
import { Effect, Layer, Redacted, Schema, Stream } from 'effect';
import { Chat, Tool, Toolkit, type Prompt } from 'effect/ai';
import { FetchHttpClient, HttpClient, HttpClientRequest } from 'effect/http';
import { z } from 'zod';
import type { OpenCodeConfig } from '../config';
import { parseAnswer, type Agent, type AgentRequest, type AgentTool } from './agent.service';
import { AiProviderError } from './errors';

/** Room to look things up and answer, the same limit as the Claude path. */
const MAX_TURNS = 3;

export type OpenCodeAgent = Pick<Agent, 'available' | 'run' | 'stream'>;

function toolkitFor(tools: AgentTool[]) {
  const toolkit = Toolkit.make(
    ...tools.map((one) =>
      Tool.dynamic(one.name, {
        description: one.description,
        parameters: z.toJSONSchema(z.object(one.input)) as Record<string, unknown>,
        success: Schema.String,
      }),
    ),
  );
  const handlers = Object.fromEntries(
    tools.map((one) => [
      one.name,
      (input: unknown) =>
        // A tool that fails tells the model so, and the model answers without it.
        one.handler(input).pipe(Effect.catch((error) => Effect.succeed(`Erreur: ${error.message}`))),
    ]),
  );
  return { toolkit, layer: toolkit.toLayer(handlers as never) };
}

function promptFor(request: AgentRequest): Prompt.RawInput {
  const schema = JSON.stringify(request.schema);
  const system = `${request.system}\n\nRéponds uniquement avec un objet JSON conforme à ce schéma, sans bloc de code:\n${schema}`;
  const image =
    request.image === undefined
      ? []
      : [
          {
            type: 'file' as const,
            mediaType: request.image.mediaType,
            data: Buffer.from(request.image.base64, 'base64'),
          },
        ];
  return [
    { role: 'system', content: system },
    { role: 'user', content: [...image, { type: 'text', text: request.text }] },
  ];
}

/** Stands where `AgentService` does, for the calls that want a JSON answer. */
export function makeOpenCodeAgent(config: OpenCodeConfig): OpenCodeAgent {
  const apiKey = Redacted.value(config.apiKey);
  /** Go refuses a call without a session, and routes and caches each conversation by it. */
  const clientFor = (session: string) =>
    OpenAiClient.layer({
      apiKey: config.apiKey,
      apiUrl: config.apiUrl,
      transformClient: HttpClient.mapRequest(
        HttpClientRequest.setHeaders({ 'user-agent': 'gloups-api/1.0', 'x-opencode-session': session }),
      ),
    }).pipe(Layer.provide(FetchHttpClient.layer));

  function ask<T, E, R>(request: AgentRequest, emit: (delta: string) => Effect.Effect<void, E, R>) {
    const { toolkit, layer } = toolkitFor(request.tools ?? []);
    // No response_format: one of Go's upstreams refuses it at random, so the
    // shape rests on the prompt and on the caller validating the answer.
    const model = OpenAiLanguageModel.model(config.model, { reasoning_effort: request.effort });

    return Effect.gen(function* () {
      const tools = yield* toolkit;
      const session = yield* Chat.fromPrompt(promptFor(request));
      for (let turn = 1; ; turn += 1) {
        let text = '';
        let called = false;
        yield* session
          .streamText({ prompt: [], toolkit: tools, toolChoice: turn === MAX_TURNS ? 'none' : 'auto' })
          .pipe(
            Stream.runForEach((part) => {
              if (part.type === 'tool-call') called = true;
              if (part.type !== 'text-delta') return Effect.void;
              text += part.delta;
              return emit(part.delta);
            }),
          );
        if (!called) return { parsed: parseAnswer<T>(text), model: config.model };
      }
    }).pipe(
      Effect.provide(Layer.merge(model, layer).pipe(Layer.provide(clientFor(randomUUID())))),
      Effect.mapError((cause) =>
        cause instanceof Error && '_tag' in cause && cause._tag === 'AiError'
          ? new AiProviderError({ cause, message: 'OpenCode call failed' })
          : (cause as E),
      ),
    );
  }

  return {
    available: () => apiKey !== '',
    run: <T>(request: AgentRequest) => ask<T, never, never>(request, () => Effect.void),
    stream: <T, E = never, R = never>(
      request: AgentRequest,
      emit: (delta: string) => Effect.Effect<void, E, R>,
    ) => ask<T, E, R>({ ...request, streaming: true }, emit),
  };
}
