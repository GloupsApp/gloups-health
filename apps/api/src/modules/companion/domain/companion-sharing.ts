import { CompanionError } from "@companion/domain/companion-error";

const syntheticSharingPolicy = {
  categories: [
    "sleep",
    "movement",
    "workouts",
    "meal_records",
    "check_in_ratings",
  ],
  processor: "gloups_synthetic",
  purpose: "daily_companion",
  wordingVersion: "synthetic-sharing-v1",
} as const;

const { categories, processor, purpose, wordingVersion } =
  syntheticSharingPolicy;

const policy = {
  ...syntheticSharingPolicy,
  key: [processor, purpose, wordingVersion, ...categories.toSorted()].join(":"),
};

export interface SharingDecision {
  readonly decidedAt: string;
  readonly generation: number;
  readonly granted: boolean;
  readonly policyKey: string;
  readonly requestId: string;
}

export interface SharingChange {
  readonly expectedGeneration: number;
  readonly granted: boolean;
  readonly policyKey: string;
  readonly requestId: string;
}

export const viewSharing = (current: SharingDecision | null) => {
  if (current === null) {
    return { generation: 0, policy, state: "undecided" as const };
  }

  const { generation, decidedAt } = current;

  if (current.policyKey !== policy.key) {
    return { generation, policy, state: "renewal_required" as const };
  }

  return {
    decidedAt,
    generation,
    policy,
    state: current.granted ? ("granted" as const) : ("declined" as const),
  };
};

export type SharingView =
  | ReturnType<typeof viewSharing>
  | { readonly state: "unavailable" };

export const changeSharing = (
  current: SharingDecision | null,
  previous: SharingDecision | null,
  change: SharingChange,
  now: Date
) => {
  const generation = change.expectedGeneration + 1;

  if (previous !== null) {
    if (
      previous.generation !== generation ||
      previous.granted !== change.granted ||
      previous.policyKey !== change.policyKey
    ) {
      throw new CompanionError("COMMAND_CONFLICT");
    }

    return null;
  }

  if (
    change.policyKey !== policy.key ||
    change.expectedGeneration !== (current?.generation ?? 0)
  ) {
    throw new CompanionError("REVISION_CONFLICT");
  }

  return {
    decidedAt: now.toISOString(),
    generation,
    granted: change.granted,
    policyKey: change.policyKey,
    requestId: change.requestId,
  };
};
