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

interface AnthropicLikeError {
  status?: number;
  message?: string;
  headers?: Record<string, string> | Headers;
  error?: { error?: { type?: string; message?: string } };
}

/**
 * Everything the API said about a refusal, in one line. Logging only our own
 * conclusion left "saturated" unexplained: which limit, for how long, and
 * whether it was a limit at all.
 */
export function describeAiError(error: unknown): string {
  const candidate = (error ?? {}) as AnthropicLikeError;
  const headers = candidate.headers;
  const read = (name: string): string | undefined =>
    headers instanceof Headers ? (headers.get(name) ?? undefined) : headers?.[name];

  const parts = [`status=${candidate.status ?? '?'}`, `type=${candidate.error?.error?.type ?? '?'}`];

  for (const name of [
    'retry-after',
    'anthropic-ratelimit-requests-remaining',
    'anthropic-ratelimit-input-tokens-remaining',
    'anthropic-ratelimit-output-tokens-remaining',
    'anthropic-ratelimit-unified-reset',
    'anthropic-ratelimit-unified-status',
  ]) {
    const value = read(name);
    if (value !== undefined) parts.push(`${name}=${value}`);
  }

  const message = candidate.error?.error?.message ?? candidate.message;
  if (message !== undefined) parts.push(`message=${message.slice(0, 200)}`);

  return parts.join(' ');
}

export function translateAiError(error: unknown): Error {
  const candidate = (error ?? {}) as AnthropicLikeError;
  const type = candidate.error?.error?.type;

  if (type === 'rate_limit_error' || candidate.status === 429) {
    return new AiUnavailableException('ai_rate_limited');
  }
  // permission_error covers a credential the organisation is not allowed to use,
  // which is a configuration problem rather than a transient one.
  if (
    type === 'authentication_error' ||
    type === 'permission_error' ||
    candidate.status === 401 ||
    candidate.status === 403
  ) {
    return new AiUnavailableException('ai_credential_invalid');
  }
  if (type === 'overloaded_error' || candidate.status === 529) {
    return new AiUnavailableException('ai_overloaded');
  }

  return error instanceof Error ? error : new Error(String(error));
}
