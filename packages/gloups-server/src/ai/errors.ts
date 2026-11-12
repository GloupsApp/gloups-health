import { Data } from 'effect';
import { AiUnavailable } from '../shared/domain/refusals';

export class AiProviderError extends Data.TaggedError('AiProviderError')<{
  readonly cause: unknown;
  readonly message: string;
}> {}

export class AiAnswerError extends Data.TaggedError('AiAnswerError')<{
  readonly workflow: 'batch' | 'ideas' | 'week';
}> {}

export type AgentError = AiProviderError | AiUnavailable;

/**
 * What a provider refusal means to the person waiting. A spent credit balance
 * and a rate limit both read as ai_rate_limited.
 */
export function translateAiError(reason: string, cause: unknown): AgentError {
  switch (reason) {
    case 'RateLimitError':
    case 'QuotaExhaustedError':
      return new AiUnavailable({ code: 'ai_rate_limited' });
    case 'AuthenticationError':
      return new AiUnavailable({ code: 'ai_credential_invalid' });
    case 'InternalProviderError':
    case 'NetworkError':
      return new AiUnavailable({ code: 'ai_overloaded' });
    default:
      return new AiProviderError({ cause, message: 'Model call failed' });
  }
}
