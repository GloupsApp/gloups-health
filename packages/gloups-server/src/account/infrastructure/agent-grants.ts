import { and, arrayContains, eq, gt, inArray, isNull, or } from 'drizzle-orm';
import { Array as Arr, DateTime, Effect, Function } from 'effect';
import type { Database } from '../../db/database';
import { oauthAccessToken, oauthClient, oauthConsent, oauthRefreshToken } from '../../db/schema';
import { UserId } from '../../shared/domain/user-id';
import { type AgentGrant, type ConnectedAgent, isAgentScope } from '../domain/agent-access';

/**
 * How agents' tokens are kept: a SHA-256 digest, so a copy of the database
 * opens nothing. Better Auth stores them this way, and the MCP endpoint finds
 * them the same way.
 */
export function digestToken(token: string): Promise<string> {
  return crypto.subtle
    .digest('SHA-256', new TextEncoder().encode(token))
    .then((digest) => Buffer.from(digest).toString('base64url'));
}

function grantsOn(db: Database['Service'], resource: string) {
  const grant = Effect.fn('AgentGrants.grant')(function* (token: string) {
    const hashed = yield* Effect.promise(() => digestToken(token));
    const now = yield* DateTime.nowAsDate;
    const [row] = yield* db
      .select({
        userId: oauthAccessToken.userId,
        clientId: oauthAccessToken.clientId,
        scopes: oauthAccessToken.scopes,
        disabled: oauthClient.disabled,
      })
      .from(oauthAccessToken)
      .innerJoin(oauthClient, eq(oauthClient.clientId, oauthAccessToken.clientId))
      .where(
        and(
          eq(oauthAccessToken.token, hashed),
          isNull(oauthAccessToken.revoked),
          gt(oauthAccessToken.expiresAt, now),
          // A token for another resource, or for none, does not open this one.
          arrayContains(oauthAccessToken.resources, [resource]),
        ),
      )
      .limit(1)
      .pipe(Effect.orDie);
    if (row === undefined || row.userId === null || row.disabled === true) return null;
    return {
      userId: UserId.make(row.userId),
      clientId: row.clientId,
      scopes: Arr.filter(row.scopes, isAgentScope),
    } satisfies AgentGrant;
  });

  const connected = Effect.fn('AgentGrants.connected')(function* (userId: UserId) {
    const rows = yield* db
      .select({
        clientId: oauthConsent.clientId,
        name: oauthClient.name,
        uri: oauthClient.uri,
        icon: oauthClient.icon,
        scopes: oauthConsent.scopes,
        connectedAt: oauthConsent.createdAt,
      })
      .from(oauthConsent)
      .innerJoin(oauthClient, eq(oauthClient.clientId, oauthConsent.clientId))
      .where(eq(oauthConsent.userId, userId))
      .orderBy(oauthConsent.createdAt)
      .pipe(Effect.orDie);
    return Arr.map(
      rows,
      (row): ConnectedAgent => ({
        clientId: row.clientId,
        name: row.name ?? 'Unnamed agent',
        uri: row.uri,
        icon: row.icon,
        scopes: Arr.filter(row.scopes, isAgentScope),
        connectedAt: row.connectedAt,
      }),
    );
  });

  /** The grant goes, and every token with it: Better Auth's own consent removal leaves them working. */
  const disconnect = Effect.fn('AgentGrants.disconnect')(function* (userId: UserId, clientId: string) {
    yield* db
      .transaction((tx) =>
        Effect.gen(function* () {
          const mine = and(eq(oauthAccessToken.userId, userId), eq(oauthAccessToken.clientId, clientId));
          const refresh = tx
            .select({ id: oauthRefreshToken.id })
            .from(oauthRefreshToken)
            .where(and(eq(oauthRefreshToken.userId, userId), eq(oauthRefreshToken.clientId, clientId)));
          yield* tx.delete(oauthAccessToken).where(or(mine, inArray(oauthAccessToken.refreshId, refresh)));
          yield* tx
            .delete(oauthRefreshToken)
            .where(and(eq(oauthRefreshToken.userId, userId), eq(oauthRefreshToken.clientId, clientId)));
          yield* tx
            .delete(oauthConsent)
            .where(and(eq(oauthConsent.userId, userId), eq(oauthConsent.clientId, clientId)));
        }),
      )
      .pipe(Effect.orDie);
  });

  return { grant, connected, disconnect };
}

/** What `agentGrants` answers: reading, listing and taking back agents' grants. */
export type AgentGrants = ReturnType<typeof grantsOn>;

/**
 * Agents' grants, read straight from the tables Better Auth writes. A token is
 * checked here on every call rather than trusted until it expires, so taking
 * an agent's access away ends it at once.
 */
export const agentGrants: {
  (resource: string): (db: Database['Service']) => AgentGrants;
  (db: Database['Service'], resource: string): AgentGrants;
} = Function.dual(2, grantsOn);
