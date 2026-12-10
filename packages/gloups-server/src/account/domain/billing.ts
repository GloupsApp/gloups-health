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
export function isPaid(tier: string, paidUntil: Date | null, now: Date): boolean {
  return tier === 'paid' && (paidUntil === null || paidUntil.getTime() > now.getTime());
}

export function billingAction(type: string, expiresAtMs?: number | null): 'grant' | 'revoke' | 'none' {
  if (ENTITLING.has(type)) return 'grant';
  if (type === BOUNDED) return typeof expiresAtMs === 'number' ? 'grant' : 'none';
  if (REVOKING.has(type)) return 'revoke';
  return 'none';
}
