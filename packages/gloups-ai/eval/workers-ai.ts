/** Workers AI over HTTP: what a Worker's binding does, for a script on this machine. */
import type { LanguageModelClient } from '@alchemy.run/cloudflare/AI/LanguageModel';
import { Config, Effect } from 'effect';
import { HttpClient, HttpClientRequest, HttpClientResponse } from 'effect/http';

/** The two names the scripts of the server use. The token needs Workers AI, read and edit. */
const access = Config.all({
  account: Config.NonEmptyString('CLOUDFLARE_ACCOUNT_ID'),
  token: Config.Redacted('CLOUDFLARE_API_TOKEN'),
});

export const workersAiOverHttp = Effect.gen(function* () {
  const { account, token } = yield* access;
  const client = yield* HttpClient.HttpClient;
  const context = yield* Effect.context();
  const run = (model: string, input: object) =>
    HttpClientRequest.post(`https://api.cloudflare.com/client/v4/accounts/${account}/ai/run/${model}`).pipe(
      HttpClientRequest.bearerToken(token),
      HttpClientRequest.bodyJsonUnsafe(input),
      client.execute,
      Effect.map(HttpClientResponse.toWeb),
      Effect.flatMap(Effect.fromOption),
      Effect.runPromiseWith(context),
    );
  // SAFETY: of all a binding does, the engine asks for `run` alone, and always for the raw response.
  const raw = Effect.succeed({ run }) as unknown as LanguageModelClient['raw'];
  return { raw };
});
