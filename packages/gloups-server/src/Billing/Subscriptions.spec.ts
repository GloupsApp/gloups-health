import { PersonId } from '@gloups/domain/Person.id';
import { describe, expect, it } from 'bun:test';
import { Array as Arr, Effect, Layer, Option, Redacted } from 'effect';
import { HttpClient, HttpClientResponse } from 'effect/http';
import { Settings } from '../Settings.ts';
import { Subscriptions, SubscriptionsLive } from './Subscriptions.ts';

/** The store, which answers this, and what it was asked. */
function store(answer: () => Response, storeApi: Settings['Service']['storeApi']) {
  const asked: string[] = [];
  const http = HttpClient.make((request, url) =>
    Effect.sync(() => {
      asked.push(`${request.method} ${url.href} ${request.headers.authorization}`);
      return HttpClientResponse.fromWeb(request, answer());
    }),
  );
  const paidUntil = Subscriptions.use((subscriptions) => subscriptions.paidUntil(PersonId.make('sam'))).pipe(
    Effect.provide(SubscriptionsLive),
    Effect.provide([
      Layer.succeed(HttpClient.HttpClient, http),
      Layer.succeed(Settings, { storeApi } as Settings['Service']),
    ]),
  );
  return { asked, paidUntil };
}

const mine = Option.some({ key: Redacted.make('synthetic-key'), project: 'proj' });
const list = (...ends: readonly (number | null)[]) => () =>
  Response.json({
    object: 'list',
    items: Arr.map(ends, (expires_at) => ({ object: 'customer.active_entitlement', entitlement_id: 'entl', expires_at })),
    next_page: null,
    url: '/synthetic',
  });

describe('until when someone paid', () => {
  it.each([
    ['the latest end of what is active', list(1_000, 3_000, null, 2_000), 3_000],
    ['nothing when nothing is active', list(), null],
    ['nothing when what is active never ends', list(null), null],
    ['nothing of someone the store never saw', () => Response.json({ object: 'error' }, { status: 404 }), null],
  ] as const)('is %s', (_, answer, expected) => {
    const { asked, paidUntil } = store(answer, mine);
    return Effect.runPromise(paidUntil).then((until) => {
      expect(until).toBe(expected);
      expect(asked).toEqual([
        'GET https://api.revenuecat.com/v2/projects/proj/customers/sam/active_entitlements Bearer synthetic-key',
      ]);
    });
  });

  it('breaks when the store does not say, without naming anybody', () => {
    const { paidUntil } = store(() => Response.json({ object: 'error' }, { status: 403 }), mine);
    return Effect.runPromiseExit(paidUntil).then((exit) => {
      expect(String(exit)).toContain('The store did not say what is paid: Forbidden');
      expect(String(exit)).not.toContain('sam');
    });
  });

  it('is nothing where the store cannot be asked', () => {
    const { asked, paidUntil } = store(list(1_000), Option.none());
    return Effect.runPromise(paidUntil).then((until) => {
      expect([until, asked]).toEqual([null, []]);
    });
  });
});
