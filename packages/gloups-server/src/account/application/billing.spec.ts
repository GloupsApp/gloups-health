import { beforeEach, describe, expect, it } from 'bun:test';
import { Effect, Layer } from 'effect';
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
  Effect.runPromise(
    Effect.service(Billing).pipe(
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
    ),
  );

beforeEach(() => {
  exists = true;
  granted = [];
  revoked = [];
  fresh = true;
});

describe('Billing.handle', () => {
  it('grants on a renewal, keeping the product and the end date', async () => {
    expect(await handle('RENEWAL', { productId: 'yearly', expiresAtMs: 1_000 })).toEqual({ handled: true });
    expect(granted).toMatchObject([{ productId: 'yearly', expiresAt: new Date(1_000) }]);
  });

  it('grants without an end date or a product', async () => {
    await handle('INITIAL_PURCHASE');

    expect(granted).toMatchObject([{ productId: 'unknown', expiresAt: null }]);
  });

  it('grants an entitlement given by hand until its end date', async () => {
    expect(
      await handle('NON_RENEWING_PURCHASE', { productId: 'rc_promo_gloups_pro_lifetime', expiresAtMs: 2_000 }),
    ).toEqual({ handled: true });
    expect(granted).toMatchObject([{ productId: 'rc_promo_gloups_pro_lifetime', expiresAt: new Date(2_000) }]);
  });

  it('ignores a purchase that never renews and never ends', async () => {
    expect(await handle('NON_RENEWING_PURCHASE', { expiresAtMs: null })).toEqual({ handled: false });
    expect(granted).toEqual([]);
  });

  it('revokes on an expiration and a refund', async () => {
    await handle('EXPIRATION');
    await handle('REFUND');

    expect(revoked).toHaveLength(2);
  });

  it('orders events by when the store saw them, or by arrival without a timestamp', async () => {
    await handle('RENEWAL', { eventAtMs: 5_000 });
    const before = Date.now();
    await handle('EXPIRATION');

    expect(granted[0].eventAt).toEqual(new Date(5_000));
    expect(revoked[0].getTime()).toBeGreaterThanOrEqual(before);
  });

  it('answers unhandled for an event older than the one kept', async () => {
    fresh = false;

    expect(await handle('EXPIRATION', { eventAtMs: 1 })).toEqual({ handled: false });
  });

  it('leaves a cancellation alone: the paid period runs to its end', async () => {
    expect(await handle('CANCELLATION')).toEqual({ handled: false });
    expect(revoked).toEqual([]);
  });

  it('ignores an event for someone it does not know', async () => {
    exists = false;

    expect(await handle('RENEWAL')).toEqual({ handled: false });
    expect(granted).toEqual([]);
  });
});
