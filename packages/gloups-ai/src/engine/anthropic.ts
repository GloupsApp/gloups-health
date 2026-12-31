import { AnthropicClient, AnthropicLanguageModel } from '@effect/ai-anthropic';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Redacted from 'effect/Redacted';
import { HttpClient, HttpClientRequest, HttpClientResponse } from 'effect/http';

import { Models } from './models.ts';

/** Room to think and to answer: thinking counts as output, and the provider's own default is the model's maximum. */
const MAX_OUTPUT_TOKENS = 16_000;

interface Provider {
  /** Empty when none is set: every call then ends in `ai_credential_invalid`, and none leaves. */
  readonly apiKey: Redacted.Redacted;
  readonly apiUrl: string;
  readonly models: Pick<Models['Service'], 'photos' | 'words'>;
}

/** Answers what the provider answers a wrong key, without asking it. */
const refusing = (client: HttpClient.HttpClient): HttpClient.HttpClient =>
  HttpClient.transform(client, (_unsent, request) =>
    Effect.succeed(HttpClientResponse.fromWeb(request, new Response(null, { status: 401 }))),
  );

const clientLayer = ({ apiKey, apiUrl }: Provider) =>
  AnthropicClient.layer({
    apiKey,
    apiUrl,
    transformClient: (client) =>
      Redacted.value(apiKey) === ''
        ? refusing(client)
        : client.pipe(
            HttpClient.mapRequest(HttpClientRequest.setHeader('user-agent', 'gloups-api/1.0')),
            // The provider has no use for our trace ids.
            HttpClient.transformResponse(Effect.provideService(HttpClient.TracerPropagationEnabled, false)),
          ),
  });

/** Claude, over Anthropic's own API. */
export const anthropicLayer = (provider: Provider) =>
  Layer.effect(
    Models,
    AnthropicClient.AnthropicClient.pipe(Effect.map((client) =>
      Models.of({
        ...provider.models,
        provider: 'anthropic',
        /**
         * The shape of an answer rests on the prompt and on what reads it. Tool inputs
         * have optional fields, which strict schemas do not allow.
         */
        layer: ({ effort, model }) =>
          AnthropicLanguageModel.model(model, {
            max_tokens: MAX_OUTPUT_TOKENS,
            // The privacy policy says where requests are processed.
            inference_geo: 'us',
            output_config: { effort },
            strictJsonSchema: false,
          }).pipe(Layer.provide(Layer.succeed(AnthropicClient.AnthropicClient, client))),
      }),
    )),
  ).pipe(Layer.provide(clientLayer(provider)));
