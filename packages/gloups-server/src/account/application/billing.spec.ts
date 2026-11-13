import { beforeEach, describe, expect, it } from 'bun:test';
import { Effect, Layer } from 'effect';
import { Billing } from './billing';
import { Subscriptions } from './subscriptions';

let exists: boolean;
let granted: { productId: string; expiresAt: Date | null }[];
let revoked: number;

const memory = Layer.succeed(
  Subscriptions,
  Subscriptions.of({
    accountExists: () => Effect.sync(() => exists),
    grant: (_, productId, expiresAt) =>
      Effect.sync(() => {
        granted.push({ productId, expiresAt });
      }),
    revoke: () =>
      Effect.sync(() => {
        revoked += 1;
      }),
  }),
);

const handle = (type: string, extra: { productId?: string; expiresAtMs?: number | null } = {}) =>
  Effect.runPromise(
    Effect.service(Billing).pipe(
      Effect.flatMap((billing) =>
        billing.handle({ type, userId: 'user-1', productId: extra.productId, expiresAtMs: extra.expiresAtMs }),
      ),
      Effect.provide(Billing.layer.pipe(Layer.provide(memory))),
    ),
  );

beforeEach(() => {
  exists = true;
  granted = [];
  revoked = 0;
});

describe('Billing.handle', () => {
  it('grants on a renewal, keeping the product and the end date', async () => {
    expect(await handle('RENEWAL', { productId: 'yearly', expiresAtMs: 1_000 })).toEqual({ handled: true });
    expect(granted).toEqual([{ productId: 'yearly', expiresAt: new Date(1_000) }]);
  });

  it('grants without an end date or a product', async () => {
    await handle('INITIAL_PURCHASE');

    expect(granted).toEqual([{ productId: 'unknown', expiresAt: null }]);
  });

  it('grants an entitlement given by hand until its end date', async () => {
    expect(
      await handle('NON_RENEWING_PURCHASE', { productId: 'rc_promo_gloups_pro_lifetime', expiresAtMs: 2_000 }),
    ).toEqual({ handled: true });
    expect(granted).toEqual([{ productId: 'rc_promo_gloups_pro_lifetime', expiresAt: new Date(2_000) }]);
  });

  it('ignores a purchase that never renews and never ends', async () => {
    expect(await handle('NON_RENEWING_PURCHASE', { expiresAtMs: null })).toEqual({ handled: false });
    expect(granted).toEqual([]);
  });

  it('revokes on an expiration and a refund', async () => {
    await handle('EXPIRATION');
    await handle('REFUND');

    expect(revoked).toBe(2);
  });

  it('leaves a cancellation alone: the paid period runs to its end', async () => {
    expect(await handle('CANCELLATION')).toEqual({ handled: false });
    expect(revoked).toBe(0);
  });

  it('ignores an event for someone it does not know', async () => {
    exists = false;

    expect(await handle('RENEWAL')).toEqual({ handled: false });
    expect(granted).toEqual([]);
  });
});
