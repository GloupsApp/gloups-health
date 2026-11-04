import { describe, expect, it } from 'bun:test';
import { AiUnavailableException, translateAiError } from './errors';

const anthropicError = (type: string, status: number) => ({
  status,
  error: { type: 'error', error: { type, message: 'Error' } },
});

describe('translateAiError', () => {
  it('turns a spent usage window into something the client can show', () => {
    const translated = translateAiError(anthropicError('rate_limit_error', 429));

    expect(translated).toBeInstanceOf(AiUnavailableException);
    expect((translated as AiUnavailableException).getResponse()).toEqual({
      code: 'ai_rate_limited',
    });
  });

  it('treats a credential the organisation may not use as a credential problem', () => {
    const translated = translateAiError(anthropicError('permission_error', 403));
    expect((translated as AiUnavailableException).getResponse()).toEqual({
      code: 'ai_credential_invalid',
    });
  });

  it('separates a bad credential from a busy model', () => {
    expect((translateAiError(anthropicError('authentication_error', 401)) as AiUnavailableException).getResponse()).toEqual({ code: 'ai_credential_invalid' });
    expect((translateAiError(anthropicError('overloaded_error', 529)) as AiUnavailableException).getResponse()).toEqual({ code: 'ai_overloaded' });
  });

  it('falls back on the status when the body says nothing', () => {
    expect(translateAiError({ status: 429 })).toBeInstanceOf(AiUnavailableException);
  });

  it('leaves our own bugs as they are', () => {
    const bug = new TypeError('cannot read properties of undefined');
    expect(translateAiError(bug)).toBe(bug);
  });

  it('wraps something that is not even an error', () => {
    expect(translateAiError('boom')).toBeInstanceOf(Error);
  });
});
