import { dual } from 'effect/Function';

const ENTITLING = new Set([
  'INITIAL_PURCHASE',
  'RENEWAL',
  'UNCANCELLATION',
  'PRODUCT_CHANGE',
  'SUBSCRIPTION_EXTENDED',
]);

/**
 * What only pays with an end date: one without could unlock the app for good.
 * A purchase that never renews is an entitlement granted by hand (store
 * PROMOTIONAL), such as the App Review account's. A transfer brings a
 * subscription from another account, over or not.
 */
const BOUNDED = new Set(['NON_RENEWING_PURCHASE', 'TRANSFER']);

const REVOKING = new Set(['EXPIRATION', 'REFUND', 'SUBSCRIPTION_PAUSED']);

export type BillingAction = 'grant' | 'revoke' | 'none';

/** What a store event of this type does to a plan. A cancellation does nothing: the paid period runs to its end. */
export const billingAction: {
  (paidUntil: number | null): (type: string) => BillingAction;
  (type: string, paidUntil: number | null): BillingAction;
} = dual(2, (type: string, paidUntil: number | null): BillingAction => {
  if (ENTITLING.has(type)) return 'grant';
  if (BOUNDED.has(type)) return paidUntil === null ? 'none' : 'grant';
  if (REVOKING.has(type)) return 'revoke';
  return 'none';
});

/** The plan as the store last described it. */
export interface PlanFacts {
  readonly paid: boolean;
  /** Null when the store gives no end date. */
  readonly paidUntil: number | null;
}

/** Paid until the store's end date: a missed expiry webhook does not leave the app unlocked. */
export const isPaid: {
  (now: number): (plan: PlanFacts) => boolean;
  (plan: PlanFacts, now: number): boolean;
} = dual(
  2,
  (plan: PlanFacts, now: number): boolean => plan.paid && (plan.paidUntil === null || plan.paidUntil > now),
);
