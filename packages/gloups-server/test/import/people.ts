import { Array as Arr, DateTime, Record as Rec, Result, Schema, String as Str } from 'effect';
import { READ, type RawRow, type Source } from '../../scripts/import-neon/source.ts';
import type { Tables } from './old-database.ts';

/*
 * Synthetic people as the old server kept them. Ada, who used everything, and
 * Bob, who only signed up, come with what that server exported of them; Cara
 * has months of days, so that she moves in more than one request.
 */

const Golden = Schema.Struct({
  rows: Schema.Record(Schema.String, Schema.Array(Schema.Record(Schema.String, Schema.Unknown))),
  people: Schema.Record(Schema.String, Schema.Struct({ export: Schema.Record(Schema.String, Schema.Unknown) })),
});
/** Written by that server itself: test/Import.capture.ts of the domain says how. */
const captured = new URL('../../../gloups-domain/test/Import.golden.json', import.meta.url);
export const golden = await Bun.file(captured)
  .json()
  .then((written: unknown) => Result.getOrThrow(Schema.decodeUnknownResult(Golden)(written)));

export const ada = 'ada';
export const bob = 'bob';
export const cara = '7f0c2c1e-5b57-4c8b-9a55-0c2b1d6f3e21';

export const PASSWORD = 'synthetic password';
export const emailOf = (person: string) => `${person}@example.test`;

const START = Date.UTC(2026, 7, 1, 11, 30);
const DAY = 86_400_000;
const iso = (at: number) => DateTime.formatIso(DateTime.makeUnsafe(at));

/** Eighty days of two meals, a weight a day and thirty questions to the coach. */
const months = (() => {
  const macros = { proteinG: 10.2, carbG: 20.1, fatG: 5.3, fiberG: 2.4, alcoholG: 0 };
  const twice = { proteinG: 20.4, carbG: 40.2, fatG: 10.6, fiberG: 4.8, alcoholG: 0 };
  const meals = Arr.makeBy(160, (index) => ({ id: `c-${index}`, at: iso(START + index * (DAY / 2)) }));
  return {
    user: [{ id: cara, email: emailOf(cara), createdAt: iso(START - DAY), tier: 'paid' }],
    subscription: [
      { userId: cara, provider: 'revenuecat', status: 'gloups_yearly', expiresAt: '2099-01-01T00:00:00.000Z', updatedAt: iso(START), lastEventAt: iso(START) },
    ],
    weightEntry: Arr.makeBy(80, (day) => ({ id: `cw-${day}`, userId: cara, measuredAt: iso(START + day * DAY), kg: 70.1 - day / 10, source: 'health' })),
    meal: Arr.map(meals, ({ at, id }, index) => ({
      id,
      userId: cara,
      eatenAt: at,
      createdAt: at,
      mealType: index % 2 === 0 ? 'lunch' : 'snack',
      source: 'photo',
      status: 'analyzed',
      title: `synthetic plate ${index}`,
      totalKcal: 300,
      kcalLow: 270,
      kcalHigh: 330,
      ...twice,
    })),
    mealItem: Arr.flatMap(meals, ({ id }) =>
      Arr.makeBy(2, (position) => ({ id: `${id}-${position}`, mealId: id, position, name: 'synthetic food', quantity: 100, unit: 'g', kcal: 150, ...macros })),
    ),
    mealPhoto: Arr.map(meals, ({ at, id }) => ({ id: `${id}-p`, mealId: id, key: `${cara}/${Date.parse(at)}-0a1b2c.jpg`, takenAt: at, position: 0 })),
    coachMessage: Arr.makeBy(60, (index) => ({
      id: `cm-${index}`,
      sequence: 1000 + index,
      userId: cara,
      role: index % 2 === 0 ? 'user' : 'assistant',
      content: `synthetic word ${index}`,
      createdAt: iso(START + index * 60_000),
    })),
  } satisfies Tables;
})();

/** Bob's account is from before addresses. The import stops for it, so he is given one unless a test asks. */
export function peopleRows({ bobEmail = emailOf(bob) }: { readonly bobEmail?: string | null } = {}): Tables {
  const user = Arr.map(golden.rows['user'] ?? [], (row) => (row['id'] === bob ? { ...row, email: bobEmail } : row));
  return { ...golden.rows, user };
}

export const manyDays: Tables = months;

/** An agent token as it is handed out, and what the old server kept beside it. */
export const AGENT_TOKEN = 'synthetic-agent-token';
export const SESSION_TOKEN = 'syntheticSessionTokenOfAda000001';

const later = '2099-01-01T00:00:00.120Z';

/** What the sign-in library, the agents and the catalogue kept. */
export function otherRows(kept: { readonly password: string; readonly agentToken: string; readonly resource: string }): Tables {
  const { agentToken, password, resource } = kept;
  const at = '2026-11-09T08:07:06.050Z';
  const label = { kcalPer100: 63.5, proteinPer100: 11, carbPer100: 4, fatPer100: 0.2, version: 6, fetchedAt: at };
  const food = { quantity: 1, unit: 'bowl', grams: 200, ciqualCode: null, hidden: false, kcal: 300, proteinG: 6, carbG: 65, fatG: 1, fiberG: 2, alcoholG: 0, alternatives: [], confidence: 0.9 };
  const estimation = { title: 'Rice', mealType: 'lunch', items: [{ name: 'Rice', ...food }], uncertainty: 0.1, notFood: false, scale: '' };
  return {
    account: [
      ...Arr.map([ada, bob, cara], (id) => ({ id: `a-${id}`, userId: id, providerId: 'credential', accountId: id, password, createdAt: at, updatedAt: at })),
      { id: 'a-apple', userId: ada, providerId: 'apple', accountId: '000001.synthetic.0001', password: null, createdAt: later, updatedAt: at },
    ],
    session: [{ id: 's-1', userId: ada, token: SESSION_TOKEN, expiresAt: later, createdAt: at, updatedAt: at }],
    verification: [{ id: 'v-1', identifier: 'synthetic', value: 'synthetic', expiresAt: at, createdAt: at, updatedAt: at }],
    oauthResource: [
      { id: 'r-1', identifier: resource, name: 'Gloups', allowedScopes: ['meals:read', 'body:read', 'offline_access'], createdAt: at, updatedAt: at },
    ],
    oauthClient: [
      {
        id: 'c-1', clientId: 'agent-1', name: 'Agent', redirectUris: ['http://127.0.0.1:9/callback'],
        scopes: ['meals:read'], grantTypes: ['authorization_code'], requirePKCE: true, metadata: { b: 1, a: [true, null] },
        createdAt: at, updatedAt: at,
      },
    ],
    oauthClientResource: [{ id: 'cr-1', clientId: 'agent-1', resourceId: resource, createdAt: at }],
    oauthConsent: [
      { id: 'g-1', clientId: 'agent-1', userId: ada, scopes: ['meals:read'], resources: [resource], createdAt: at, updatedAt: at },
    ],
    oauthRefreshToken: [
      { id: 'rt-1', token: 'synthetic-digest', clientId: 'agent-1', sessionId: 's-1', userId: ada, scopes: ['meals:read'], resources: [resource], expiresAt: later, createdAt: at },
    ],
    oauthAccessToken: [
      { id: 'at-1', token: agentToken, clientId: 'agent-1', sessionId: 's-1', userId: ada, refreshId: 'rt-1', scopes: ['meals:read'], resources: [resource], expiresAt: later, createdAt: at },
    ],
    oauthClientAssertion: [{ id: 'ca-1', expiresAt: later }],
    aiSpend: Arr.makeBy(120, (index) => ({
      id: `sp-${index}`, userId: index % 3 === 0 ? null : ada, purpose: 'text', model: 'a-model', costUsd: 0.0012 * index,
      inputTokens: 10, outputTokens: 5, cachedTokens: 0, durationMs: 900, createdAt: at,
    })),
    product: [
      { barcode: '3033710065967', name: 'Skyr', nameEn: null, additives: null, allergens: ['en:milk'], categories: ['en:skyrs'], ...label },
      // No verdict the domain knows, but still a product.
      { barcode: '3033710065968', name: 'Thé', nameEn: 'Tea', additives: ['e330'], allergens: null, categories: null, ...label },
    ],
    additive: [
      { code: 'e330', name: 'Citric acid', risk: 'none', adi: null, sourceUrl: null, fetchedAt: at },
      { code: 'e999', name: 'Odd', risk: 'a word nobody knows', adi: null, sourceUrl: null, fetchedAt: at },
    ],
    analysisCache: [
      { hash: Str.repeat(64)('a'), result: estimation, model: 'a-model', hits: 3, createdAt: at },
      // From before a field was added: the old server asked again.
      { hash: Str.repeat(64)('b'), result: { title: 'Old' }, model: 'a-model', hits: 1, createdAt: at },
    ],
    catalogEntry: [{ barcode: '3033710065967', name: 'Skyr', kcal: 63 }],
  };
}

const nothing = Rec.map(READ, (): readonly RawRow[] => []);

/** Rows as `readSource` hands them over, with nothing in the tables not given. */
export const sourceOf = (tables: Tables): Source => ({ rows: { ...nothing, ...tables }, catalogue: 0 });
