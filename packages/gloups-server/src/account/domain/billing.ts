const ENTITLING = new Set([
  'INITIAL_PURCHASE',
  'RENEWAL',
  'UNCANCELLATION',
  'PRODUCT_CHANGE',
  'SUBSCRIPTION_EXTENDED',
]);

const REVOKING = new Set(['EXPIRATION', 'REFUND', 'SUBSCRIPTION_PAUSED']);

/** The slice of a store event that decides whether someone is paying. */
export interface BillingEvent {
  readonly type: string;
  readonly userId: string;
  readonly productId: string | undefined;
  readonly expiresAtMs: number | null | undefined;
}

export function billingAction(type: string): 'grant' | 'revoke' | 'none' {
  if (ENTITLING.has(type)) return 'grant';
  if (REVOKING.has(type)) return 'revoke';
  return 'none';
}
