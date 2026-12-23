/**
 * What Gloups keeps of the person behind an account: the address they sign in
 * with. The name and picture Apple or Google offer are dropped before they are
 * written, so they can never leak.
 */
export function withoutPersona<T extends object>(user: T): Omit<T, 'name' | 'image'> & { name: ''; image: null } {
  return { ...user, name: '', image: null };
}

/** A session says who holds it and until when, not where it was opened from. */
export function withoutWhereabouts<T extends object>(
  session: T,
): Omit<T, 'ipAddress' | 'userAgent'> & { ipAddress: null; userAgent: null } {
  return { ...session, ipAddress: null, userAgent: null };
}

/**
 * A provider's tokens open its own API, which Gloups never calls. Only the link
 * itself is kept: which provider, and who the person is there.
 */
export function withoutProviderTokens<T extends object>(
  account: T,
): Omit<T, 'accessToken' | 'refreshToken' | 'idToken'> & { accessToken: null; refreshToken: null; idToken: null } {
  return { ...account, accessToken: null, refreshToken: null, idToken: null };
}
