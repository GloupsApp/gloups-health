import { Effect } from 'effect';
import { Base64Url } from 'effect/encoding';
import { sha256 } from '../sha256.ts';

/**
 * How agents' tokens are kept: a SHA-256 digest, so a copy of the database
 * opens nothing. Better Auth stores them this way, and `AgentGrants` finds them
 * the same way.
 */
export const digestToken = (token: string) => Effect.map(sha256(token), Base64Url.encode);
