import { Data } from 'effect';
import { ServiceUnavailableException } from '../http/errors';

/**
 * The model refused for a reason the user can act on, or at least understand.
 * Anything else stays a 500: it is our bug, not their problem.
 */
export class AiUnavailableException extends ServiceUnavailableException {
  constructor(code: 'ai_rate_limited' | 'ai_credential_invalid' | 'ai_overloaded') {
    super({ code });
  }
}

export class AiProviderError extends Data.TaggedError('AiProviderError')<{
  readonly cause: unknown;
  readonly message: string;
}> {}

export class AiAnswerError extends Data.TaggedError('AiAnswerError')<{
  readonly workflow: 'batch' | 'ideas' | 'week';
}> {}

export type AgentError = AiProviderError | AiUnavailableException;

/**
 * What a provider refusal means to the person waiting. OpenCode Go's monthly
 * cap arrives as a rate limit or a spent quota, so it reads as ai_rate_limited.
 */
export function translateAiError(reason: string, cause: unknown): AgentError {
  switch (reason) {
    case 'RateLimitError':
    case 'QuotaExhaustedError':
      return new AiUnavailableException('ai_rate_limited');
    case 'AuthenticationError':
      return new AiUnavailableException('ai_credential_invalid');
    case 'InternalProviderError':
    case 'NetworkError':
      return new AiUnavailableException('ai_overloaded');
    default:
      return new AiProviderError({ cause, message: 'OpenCode call failed' });
  }
}
