import { describe, expect, it } from 'bun:test';
import { formatRecoveryCode, recoveryParties } from './auth';

const account = (id: string, installationId: string, recoveryCodeHash: string | null = null) => ({
  id,
  installationId,
  recoveryCodeHash,
});

describe('formatRecoveryCode', () => {
  it('groups the code by four, with no trailing dash', () => {
    expect(formatRecoveryCode('ABCDEFGHIJKL')).toBe('ABCD-EFGH-IJKL');
  });
});

describe('recoveryParties', () => {
  it('finds no owner for a code nobody holds', () => {
    expect(recoveryParties([account('here', 'phone')], 'hash', 'phone').owner).toBeUndefined();
  });

  it('displaces the other account on this phone', () => {
    const parties = recoveryParties([account('owner', 'old', 'hash'), account('here', 'phone')], 'hash', 'phone');

    expect(parties.owner?.id).toBe('owner');
    expect(parties.displaced?.id).toBe('here');
  });

  it('displaces nobody when the owner is already here', () => {
    expect(recoveryParties([account('owner', 'phone', 'hash')], 'hash', 'phone').displaced).toBeUndefined();
  });
});
