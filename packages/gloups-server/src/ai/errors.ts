import { Schema } from 'effect';
import { dual } from 'effect/Function';
import { AiUnavailable } from '../shared/domain/refusals';

export class AiProviderError extends Schema.TaggedError<AiProviderError, { readonly brand: unique symbol }>()(
  'AiProviderError',
  { cause: Schema.Unknown, message: Schema.String },
) {}

export class AiAnswerError extends Schema.TaggedError<AiAnswerError, { readonly brand: unique symbol }>()(
  'AiAnswerError',
  { workflow: Schema.Literals(['batch', 'ideas', 'week']) },
) {}

export type AgentError = AiProviderError | AiUnavailable;

/**
 * What a provider refusal means to the person waiting. A spent credit balance
 * and a rate limit both read as ai_rate_limited.
 */
export const translateAiError: {
  (cause: unknown): (reason: string) => AgentError;
  (reason: string, cause: unknown): AgentError;
} = dual(2, (reason: string, cause: unknown): AgentError => {
  switch (reason) {
    case 'RateLimitError':
    case 'QuotaExhaustedError':
      return AiUnavailable.make({ code: 'ai_rate_limited' });
    case 'AuthenticationError':
      return AiUnavailable.make({ code: 'ai_credential_invalid' });
    case 'InternalProviderError':
    case 'NetworkError':
      return AiUnavailable.make({ code: 'ai_overloaded' });
    default:
      return AiProviderError.make({ cause, message: 'Model call failed' });
  }
});
