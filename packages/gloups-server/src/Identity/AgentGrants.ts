import * as Cloudflare from '@alchemy.run/cloudflare';
import { type AgentScope, type ConnectedAgent, isAgentScope } from '@gloups/contracts';
import { PersonId } from '@gloups/domain/Person.id';
import { Array as Arr, Context, DateTime, Effect, Layer, Option, Schema } from 'effect';
import { Digest } from 'effect/crypto';
import { bindingContext } from '../binding-context.ts';
import { AccountsDb } from './AccountsDb.ts';
import { digestToken } from './AgentToken.ts';
import { Auth } from './Auth.ts';

/** What one access token opens: whose data, through which agent, and how far. */
export interface AgentGrant {
  readonly personId: PersonId;
  readonly clientId: string;
  readonly scopes: readonly AgentScope[];
}

/** Better Auth keeps a list as JSON text, and a moment as ISO text in UTC. */
const Strings = Schema.String.pipe(Schema.Array, Schema.fromJsonString);

const GrantRow = Schema.Struct({
  userId: PersonId,
  clientId: Schema.String,
  scopes: Strings,
  allowed: Strings,
  resources: Schema.NullOr(Strings),
});

const AgentRow = Schema.Struct({
  clientId: Schema.String,
  name: Schema.NullOr(Schema.String),
  uri: Schema.NullOr(Schema.String),
  scopes: Strings,
  connectedAt: Schema.DateTimeUtcFromString,
});

const makeGrants = Effect.gen(function* () {
  const db = yield* Cloudflare.D1.QueryDatabase(AccountsDb);
  const { agentResource } = yield* Auth;
  const host = yield* bindingContext;
  const crypto = yield* Digest.Digest;

  /** What this token opens on the MCP endpoint, if it opens anything. */
  const grant = Effect.fn('AgentGrants.grant')(function* (token: string) {
    if (Option.isNone(agentResource)) return Option.none<AgentGrant>();
    const digest = yield* digestToken(token).pipe(Effect.provideService(Digest.Digest, crypto));
    const now = yield* DateTime.now;
    const found = yield* db
      .prepare(
        // A code or a refresh token used once the agent was sent away still gives a token: the consent decides.
        `SELECT t."userId", t."clientId", t.scopes, g.scopes AS allowed, t.resources
         FROM "oauthAccessToken" t JOIN "oauthClient" c ON c."clientId" = t."clientId"
           JOIN "oauthConsent" g ON g."userId" = t."userId" AND g."clientId" = t."clientId"
         WHERE t.token = ? AND t."userId" IS NOT NULL AND t.revoked IS NULL AND t."expiresAt" > ?
           AND coalesce(c.disabled, 0) = 0`,
      )
      .bind(digest, DateTime.formatIso(now))
      .first();
    if (found === null) return Option.none<AgentGrant>();
    const row = yield* Schema.decodeUnknownEffect(GrantRow)(found).pipe(Effect.orDie);
    // A token for another resource, or for none, does not open this one.
    if (!Arr.contains(row.resources ?? [], agentResource.value)) return Option.none<AgentGrant>();
    return Option.some<AgentGrant>({
      personId: row.userId,
      clientId: row.clientId,
      scopes: Arr.filter(Arr.intersection(row.scopes, row.allowed), isAgentScope),
    });
  }, Effect.provideContext(host));

  /** Every agent this person let in and has not sent away, oldest first. */
  const connected = Effect.fn('AgentGrants.connected')(function* (person: PersonId) {
    if (Option.isNone(agentResource)) return Arr.empty<ConnectedAgent>();
    const { results } = yield* db
      .prepare(
        `SELECT g."clientId", c.name, c.uri, g.scopes, g."createdAt" AS "connectedAt"
         FROM "oauthConsent" g JOIN "oauthClient" c ON c."clientId" = g."clientId"
         WHERE g."userId" = ? ORDER BY g."createdAt"`,
      )
      .bind(person)
      .all();
    const rows = yield* Schema.decodeUnknownEffect(Schema.Array(AgentRow))(results).pipe(Effect.orDie);
    return Arr.map(
      rows,
      (row): ConnectedAgent => ({
        ...row,
        name: row.name ?? 'Unnamed agent',
        scopes: Arr.filter(row.scopes, isAgentScope),
      }),
    );
  }, Effect.provideContext(host));

  /**
   * Ends one agent's access at once, and says whether it had any. Every token
   * goes with the consent, without which none given later opens anything:
   * Better Auth's own removal leaves them working.
   */
  const disconnect = Effect.fn('AgentGrants.disconnect')(function* (person: PersonId, clientId: string) {
    if (Option.isNone(agentResource)) return false;
    // The access tokens a refresh token gave go with it, too.
    const removed = yield* db.batch(
      Arr.map(['oauthAccessToken', 'oauthRefreshToken', 'oauthConsent'], (table) =>
        db.prepare(`DELETE FROM "${table}" WHERE "userId" = ? AND "clientId" = ?`).bind(person, clientId),
      ),
    );
    return Arr.some(removed, ({ meta }) => meta.changes > 0);
  }, Effect.provideContext(host));

  return { grant, connected, disconnect };
});

/**
 * Agents' grants, read straight from the tables Better Auth writes. A token is
 * checked here on every call rather than trusted until it expires, so taking
 * an agent's access away ends it at once.
 */
export class AgentGrants extends Context.Service<AgentGrants, Effect.Success<typeof makeGrants>>()(
  '@gloups/server/Identity/AgentGrants',
) {}

export const AgentGrantsLive = Layer.effect(AgentGrants, makeGrants).pipe(
  Layer.provide([Cloudflare.D1.QueryDatabaseBinding, Digest.layerWebCrypto]),
);
