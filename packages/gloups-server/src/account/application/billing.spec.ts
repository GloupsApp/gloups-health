import { beforeEach, describe, expect, it } from 'bun:test';
import { Clock, DateTime, Effect, Layer } from 'effect';
import { Billing } from './billing';
import { Subscriptions } from './subscriptions';

let exists: boolean;
let granted: { productId: string; expiresAt: Date | null; eventAt: Date }[];
let revoked: Date[];
let fresh: boolean;

const memory = Layer.succeed(
  Subscriptions,
  Subscriptions.of({
    accountExists: () => Effect.sync(() => exists),
    grant: (_, productId, expiresAt, eventAt) =>
      Effect.sync(() => {
        granted.push({ productId, expiresAt, eventAt });
        return fresh;
      }),
    revoke: (_, eventAt) =>
      Effect.sync(() => {
        revoked.push(eventAt);
        return fresh;
      }),
  }),
);

const handle = (
  type: string,
  extra: { productId?: string; expiresAtMs?: number | null; eventAtMs?: number } = {},
) =>
  Billing.pipe(
    Effect.flatMap((billing) =>
      billing.handle({
        type,
        userId: 'user-1',
        productId: extra.productId,
        expiresAtMs: extra.expiresAtMs,
        eventAtMs: extra.eventAtMs,
      }),
    ),
    Effect.provide(Billing.layer.pipe(Layer.provide(memory))),
  );

/** A JavaScript date at the given epoch milliseconds. */
const at = (ms: number): Date => DateTime.toDate(DateTime.makeUnsafe(ms));

beforeEach(() => {
  exists = true;
  granted = [];
  revoked = [];
  fresh = true;
});

describe('Billing.handle', () => {
  it('grants on a renewal, keeping the product and the end date', () =>
    Effect.gen(function* () {
      const answer = yield* handle('RENEWAL', { productId: 'yearly', expiresAtMs: 1_000 });

      expect(answer).toEqual({ handled: true });
      expect(granted).toMatchObject([{ productId: 'yearly', expiresAt: at(1_000) }]);
    }).pipe(Effect.runPromise));

  it('grants without an end date or a product', () =>
    Effect.gen(function* () {
      yield* handle('INITIAL_PURCHASE');

      expect(granted).toMatchObject([{ productId: 'unknown', expiresAt: null }]);
    }).pipe(Effect.runPromise));

  it('grants an entitlement given by hand until its end date', () =>
    Effect.gen(function* () {
      const answer = yield* handle('NON_RENEWING_PURCHASE', {
        productId: 'rc_promo_gloups_pro_lifetime',
        expiresAtMs: 2_000,
      });

      expect(answer).toEqual({ handled: true });
      expect(granted).toMatchObject([{ productId: 'rc_promo_gloups_pro_lifetime', expiresAt: at(2_000) }]);
    }).pipe(Effect.runPromise));

  it('ignores a purchase that never renews and never ends', () =>
    Effect.gen(function* () {
      const answer = yield* handle('NON_RENEWING_PURCHASE', { expiresAtMs: null });

      expect(answer).toEqual({ handled: false });
      expect(granted).toEqual([]);
    }).pipe(Effect.runPromise));

  it('revokes on an expiration and a refund', () =>
    Effect.gen(function* () {
      yield* handle('EXPIRATION');
      yield* handle('REFUND');

      expect(revoked).toHaveLength(2);
    }).pipe(Effect.runPromise));

  it('orders events by when the store saw them, or by arrival without a timestamp', () =>
    Effect.gen(function* () {
      yield* handle('RENEWAL', { eventAtMs: 5_000 });
      const before = yield* Clock.currentTimeMillis;
      yield* handle('EXPIRATION');

      expect(granted[0].eventAt).toEqual(at(5_000));
      expect(revoked[0].getTime()).toBeGreaterThanOrEqual(before);
    }).pipe(Effect.runPromise));

  it('answers unhandled for an event older than the one kept', () =>
    Effect.gen(function* () {
      fresh = false;
      const answer = yield* handle('EXPIRATION', { eventAtMs: 1 });

      expect(answer).toEqual({ handled: false });
    }).pipe(Effect.runPromise));

  it('leaves a cancellation alone: the paid period runs to its end', () =>
    Effect.gen(function* () {
      const answer = yield* handle('CANCELLATION');

      expect(answer).toEqual({ handled: false });
      expect(revoked).toEqual([]);
    }).pipe(Effect.runPromise));

  it('ignores an event for someone it does not know', () =>
    Effect.gen(function* () {
      exists = false;
      const answer = yield* handle('RENEWAL');

      expect(answer).toEqual({ handled: false });
      expect(granted).toEqual([]);
    }).pipe(Effect.runPromise));
});
