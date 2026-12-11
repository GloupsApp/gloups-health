import { Function } from 'effect';

const ENTITLING = new Set([
  'INITIAL_PURCHASE',
  'RENEWAL',
  'UNCANCELLATION',
  'PRODUCT_CHANGE',
  'SUBSCRIPTION_EXTENDED',
]);

/**
 * A purchase that never renews. The store sends it for an entitlement granted
 * by hand (store PROMOTIONAL), such as the App Review account's. It only pays
 * with an end date: one without could unlock the app for good.
 */
const BOUNDED = 'NON_RENEWING_PURCHASE';

const REVOKING = new Set(['EXPIRATION', 'REFUND', 'SUBSCRIPTION_PAUSED']);

/** The slice of a store event that decides whether someone is paying. */
export interface BillingEvent {
  readonly type: string;
  readonly userId: string;
  readonly productId: string | undefined;
  readonly expiresAtMs: number | null | undefined;
  /** When the store saw it happen. Webhooks can arrive out of order. */
  readonly eventAtMs: number | undefined;
}

/** Paid until the store's end date: a missed expiry webhook does not leave the app unlocked. */
export const isPaid: {
  (paidUntil: Date | null, now: Date): (tier: string) => boolean;
  (tier: string, paidUntil: Date | null, now: Date): boolean;
} = Function.dual(
  3,
  (tier: string, paidUntil: Date | null, now: Date): boolean =>
    tier === 'paid' && (paidUntil === null || paidUntil.getTime() > now.getTime()),
);

type BillingAction = 'grant' | 'revoke' | 'none';

/** The event type comes first; the data-last form takes only the end date, which is never a string. */
export const billingAction: {
  (expiresAtMs?: number | null): (type: string) => BillingAction;
  (type: string, expiresAtMs?: number | null): BillingAction;
} = Function.dual(
  (args) => typeof args[0] === 'string',
  (type: string, expiresAtMs?: number | null): BillingAction => {
    if (ENTITLING.has(type)) return 'grant';
    if (type === BOUNDED) return typeof expiresAtMs === 'number' ? 'grant' : 'none';
    if (REVOKING.has(type)) return 'revoke';
    return 'none';
  },
);
