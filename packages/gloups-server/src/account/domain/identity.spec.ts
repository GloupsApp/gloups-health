import { describe, expect, it } from 'bun:test';
import { DateTime } from 'effect';
import { withoutPersona, withoutProviderTokens, withoutWhereabouts } from './identity';

describe('what an account keeps', () => {
  it('keeps the address and drops the name and picture', () => {
    const kept = withoutPersona({
      email: 'ada@example.test',
      emailVerified: true,
      name: 'Ada Lovelace',
      image: 'https://example.test/ada.png',
    });

    expect(kept).toEqual({ email: 'ada@example.test', emailVerified: true, name: '', image: null });
  });

  it('keeps when a session ends and drops where it was opened from', () => {
    const expiresAt = DateTime.toDate(DateTime.makeUnsafe('2026-12-01T00:00:00Z'));
    const kept = withoutWhereabouts({
      token: 'synthetic',
      expiresAt,
      ipAddress: '203.0.113.7',
      userAgent: 'Gloups/1 iPhone',
    });

    expect(kept).toEqual({ token: 'synthetic', expiresAt, ipAddress: null, userAgent: null });
  });

  it('keeps who the person is at the provider and drops its tokens', () => {
    const kept = withoutProviderTokens({
      providerId: 'apple',
      accountId: '000123.synthetic',
      accessToken: 'synthetic-access',
      refreshToken: 'synthetic-refresh',
      idToken: 'synthetic.id.token',
    });

    expect(kept).toEqual({
      providerId: 'apple',
      accountId: '000123.synthetic',
      accessToken: null,
      refreshToken: null,
      idToken: null,
    });
  });
});
