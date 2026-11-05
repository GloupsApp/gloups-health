export interface TokenPair {
  accessToken: string;
  refreshToken: string;
}

export interface RecoveryCandidate {
  readonly id: string;
  readonly installationId: string;
  readonly recoveryCodeHash: string | null;
}

/** A code reads in groups of four. */
export function formatRecoveryCode(code: string): string {
  return code.replace(/(.{4})(?=.)/g, '$1-');
}

/**
 * Who the code belongs to, and the account already on this phone when it is a
 * different one. Recovery moves the owner here, so that one has to go.
 */
export function recoveryParties(
  candidates: readonly RecoveryCandidate[],
  codeHash: string,
  installationId: string,
): { readonly owner: RecoveryCandidate | undefined; readonly displaced: RecoveryCandidate | undefined } {
  const owner = candidates.find((account) => account.recoveryCodeHash === codeHash);
  const here = candidates.find((account) => account.installationId === installationId);
  return { owner, displaced: here !== undefined && here.id !== owner?.id ? here : undefined };
}
