import { describe, expect, it } from '@effect/vitest';

import { billingAction, isPaid } from '../../src/rules/billing.ts';

describe('billingAction', () => {
  it('grants on a purchase and on a renewal, with an end date or not', () => {
    expect(billingAction('RENEWAL', 1_000)).toBe('grant');
    expect(billingAction('INITIAL_PURCHASE', null)).toBe('grant');
  });

  it('grants an entitlement given by hand only until an end date', () => {
    expect(billingAction('NON_RENEWING_PURCHASE', 2_000)).toBe('grant');
    expect(billingAction('NON_RENEWING_PURCHASE', null)).toBe('none');
  });

  it('revokes on an expiration, a refund and a pause', () => {
    expect(billingAction('EXPIRATION', null)).toBe('revoke');
    expect(billingAction('REFUND', 1_000)).toBe('revoke');
    expect(billingAction('SUBSCRIPTION_PAUSED', null)).toBe('revoke');
  });

  it('leaves a cancellation alone: the paid period runs to its end', () => {
    expect(billingAction('CANCELLATION', 1_000)).toBe('none');
    expect(billingAction('TEST', null)).toBe('none');
  });
});

describe('isPaid', () => {
  it('ends with the paid period, to the millisecond', () => {
    expect(isPaid({ paid: true, paidUntil: 1_000 }, 999)).toBe(true);
    expect(isPaid({ paid: true, paidUntil: 1_000 }, 1_000)).toBe(false);
  });

  it('lasts when the store gives no end date', () => {
    expect(isPaid({ paid: true, paidUntil: null }, 1_000)).toBe(true);
    expect(isPaid({ paid: false, paidUntil: 2_000 }, 1_000)).toBe(false);
  });
});
