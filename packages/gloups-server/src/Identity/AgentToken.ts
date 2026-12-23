/**
 * How agents' tokens are kept: a SHA-256 digest, so a copy of the database
 * opens nothing. Better Auth stores them this way, and `AgentGrants` finds them
 * the same way.
 */
export function digestToken(token: string): Promise<string> {
  return crypto.subtle
    .digest('SHA-256', new TextEncoder().encode(token))
    .then((digest) => Buffer.from(digest).toString('base64url'));
}
