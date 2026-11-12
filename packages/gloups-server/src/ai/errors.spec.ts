import { describe, expect, it } from 'bun:test';
import { Schema } from 'effect';
import { AiUnavailable } from '../shared/domain/refusals';
import { AiProviderError, translateAiError } from './errors';

const code = (reason: string) => {
  const translated = translateAiError(reason, undefined);
  return Schema.is(AiUnavailable)(translated) ? { code: translated.code } : null;
};

describe('translateAiError', () => {
  it('turns a spent allowance into something the client can show', () => {
    expect(code('RateLimitError')).toEqual({ code: 'ai_rate_limited' });
    expect(code('QuotaExhaustedError')).toEqual({ code: 'ai_rate_limited' });
  });

  it('treats a refused key as a credential problem', () => {
    expect(code('AuthenticationError')).toEqual({ code: 'ai_credential_invalid' });
  });

  it('reads a provider failure as overload', () => {
    expect(code('InternalProviderError')).toEqual({ code: 'ai_overloaded' });
    expect(code('NetworkError')).toEqual({ code: 'ai_overloaded' });
  });

  it('keeps everything else our bug, not their problem', () => {
    expect(translateAiError('InvalidRequestError', undefined)).toBeInstanceOf(AiProviderError);
  });
});
