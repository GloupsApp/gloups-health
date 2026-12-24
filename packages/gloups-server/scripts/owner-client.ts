import { Effect, Layer, type Redacted, Schedule } from 'effect';
import { FetchHttpClient, HttpClient, HttpClientRequest } from 'effect/http';

/**
 * Asks the API as its owner. Everything these scripts send can be sent again,
 * so what a network loses is. A server that asks for minutes is not serving
 * them: that answer comes back at once.
 */
export const ownerClient = (secret: Redacted.Redacted) =>
  Layer.effect(
    HttpClient.HttpClient,
    HttpClient.HttpClient.pipe(
      Effect.map(HttpClient.mapRequest(HttpClientRequest.bearerToken(secret))),
      Effect.map(
        HttpClient.retryTransient({
          schedule: Schedule.exponential('500 millis').pipe(Schedule.while(HttpClient.retryAfterAtMost('10 seconds'))),
          times: 5,
        }),
      ),
    ),
  ).pipe(Layer.provide(FetchHttpClient.layer));
