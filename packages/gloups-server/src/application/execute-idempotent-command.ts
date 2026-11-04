import type { CommandFingerprint } from "@api/application/command-request";

interface CommandReceiptTransaction<Details> {
  receipt: (
    requestId: string
  ) => Promise<(CommandFingerprint & Details) | null>;
  saveReceipt: (receipt: CommandFingerprint & Details) => Promise<void>;
}

/** Run inside the feature's transaction, with the lock that serializes this receipt key. */
export const executeIdempotentCommand = async <Details extends object, State>(
  transaction: CommandReceiptTransaction<Details>,
  fingerprint: CommandFingerprint,
  operations: {
    apply: () => Promise<{ details: Details; state: State }>;
    replay: (receipt: CommandFingerprint & Details) => Promise<State>;
    conflict: () => Error;
  }
): Promise<{ receipt: CommandFingerprint & Details; state: State }> => {
  const previous = await transaction.receipt(fingerprint.requestId);

  if (previous !== null) {
    if (previous.digest !== fingerprint.digest) {
      throw operations.conflict();
    }

    return { receipt: previous, state: await operations.replay(previous) };
  }

  const { details, state } = await operations.apply();
  const receipt = { ...details, ...fingerprint };
  await transaction.saveReceipt(receipt);

  return { receipt, state };
};
