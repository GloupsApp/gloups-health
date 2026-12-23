import { AnthropicClient, AnthropicLanguageModel } from '@effect/ai-anthropic';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Redacted from 'effect/Redacted';
import { HttpClient, HttpClientRequest, HttpClientResponse } from 'effect/http';

export type Effort = 'high' | 'low' | 'medium';

/** Room to think and to answer: thinking counts as output, and the provider's own default is the model's maximum. */
const MAX_OUTPUT_TOKENS = 16_000;

/** The model for words, and the one for reading a photo: the smaller counts far too much on a plate. */
export class Models extends Context.Service<Models, { readonly photos: string; readonly words: string }>()(
  '@gloups/ai/engine/models',
) {}

export interface Provider {
  /** Empty when none is set: every call then ends in `ai_credential_invalid`, and none leaves. */
  readonly apiKey: Redacted.Redacted;
  readonly apiUrl: string;
  readonly models: Models['Service'];
}

/** Answers what the provider answers a wrong key, without asking it. */
const refusing = (client: HttpClient.HttpClient): HttpClient.HttpClient =>
  HttpClient.transform(client, (_unsent, request) =>
    Effect.succeed(HttpClientResponse.fromWeb(request, new Response(null, { status: 401 }))),
  );

/** What every call goes through. */
export const providerLayer = ({ apiKey, apiUrl, models }: Provider) =>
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
  }).pipe(Layer.merge(Layer.succeed(Models, models)));

/**
 * The shape of an answer rests on the prompt and on what reads it. Tool inputs
 * have optional fields, which strict schemas do not allow.
 */
export const modelLayer = (model: string, ...[effort]: [effort: Effort]) =>
  AnthropicLanguageModel.model(model, {
    max_tokens: MAX_OUTPUT_TOKENS,
    // The privacy policy says where requests are processed.
    inference_geo: 'us',
    output_config: { effort },
    strictJsonSchema: false,
  });
