import type { MovementSample } from "@companion/domain/apple-health-movement";
import type { HealthObservation } from "@companion/domain/apple-health-observation";
import type { SleepSample } from "@companion/domain/apple-health-sleep";
import type { WorkoutSample } from "@companion/domain/apple-health-workouts";
import type { CompanionSettings } from "@companion/domain/companion";
import { CompanionError } from "@companion/domain/companion-error";

export type HealthStream =
  | "sleep"
  | "steps"
  | "active_energy"
  | "exercise"
  | "workout";

export interface HealthCursor {
  readonly anchor: string;
  readonly importedAt: string;
  readonly readable: boolean;
  readonly revision: number;
  readonly since: string;
  readonly stream: HealthStream;
}

interface DisconnectedHealth {
  readonly generation: string;
  readonly phase: "disconnected";
}

interface ConnectedHealth {
  readonly cursors: readonly HealthCursor[];
  readonly deviceId: string;
  readonly generation: string;
  readonly phase: "active" | "paused";
  readonly since: string;
}

export type HealthConnection = DisconnectedHealth | ConnectedHealth;

export type ConnectionChange =
  | {
      readonly kind: "connect";
      readonly deviceId: string;
      readonly expectedGeneration: string | null;
    }
  | { readonly kind: "pause" | "remove"; readonly expectedGeneration: string };

export const changeHealthConnection = (
  current: HealthConnection | null,
  change: ConnectionChange,
  generation: string,
  since: string
): HealthConnection => {
  if ((current?.generation ?? null) !== change.expectedGeneration) {
    throw new CompanionError("REVISION_CONFLICT");
  }

  switch (change.kind) {
    case "connect": {
      const previous =
        current?.phase !== "disconnected" &&
        current?.deviceId === change.deviceId
          ? current
          : null;

      if (previous?.phase === "active") {
        return previous;
      }

      return {
        cursors: previous?.cursors ?? [],
        deviceId: change.deviceId,
        generation,
        phase: "active",
        since: previous?.since ?? since,
      };
    }

    case "pause": {
      if (current?.phase !== "active") {
        throw new CompanionError("REVISION_CONFLICT");
      }

      return { ...current, generation, phase: "paused" };
    }

    case "remove": {
      return { generation, phase: "disconnected" };
    }

    default: {
      const exhaustive: never = change;

      return exhaustive;
    }
  }
};

export interface CursorChange {
  readonly anchor: string;
  readonly deviceId: string;
  readonly expectedRevision: number;
  readonly generation: string;
  readonly stream: HealthStream;
  readonly operation: HealthOperation<HealthObservation>;
}

export const advanceHealthCursor = (
  current: HealthConnection | null,
  change: CursorChange,
  syncedAt: string
): ConnectedHealth => {
  if (
    current?.phase !== "active" ||
    current.deviceId !== change.deviceId ||
    current.generation !== change.generation
  ) {
    throw new CompanionError("REVISION_CONFLICT");
  }

  const cursor = current.cursors.find(({ stream }) => stream === change.stream);

  if ((cursor?.revision ?? 0) !== change.expectedRevision) {
    throw new CompanionError("REVISION_CONFLICT");
  }

  const { operation } = change;

  const since =
    operation.kind === "replace_window"
      ? operation.since
      : (cursor?.since ?? current.since);

  const readRecords =
    operation.added.length > 0 ||
    (operation.kind === "delta" && operation.removed.length > 0);

  return {
    ...current,
    cursors: [
      ...current.cursors.filter(({ stream }) => stream !== change.stream),
      {
        anchor: change.anchor,
        importedAt: syncedAt,
        readable: readRecords || (cursor?.readable ?? false),
        revision: change.expectedRevision + 1,
        since,
        stream: change.stream,
      },
    ],
  };
};

export type HealthOperation<Sample> =
  | {
      readonly kind: "delta";
      readonly added: readonly Sample[];
      readonly removed: readonly string[];
    }
  | {
      readonly kind: "replace_window";
      readonly added: readonly [Sample, ...Sample[]];
      readonly since: string;
    };

type HealthStreamSamples = {
  readonly sleep: SleepSample;
  readonly workout: WorkoutSample;
} & {
  readonly [Stream in MovementSample["kind"]]: Extract<
    MovementSample,
    { kind: Stream }
  >;
};

export type HealthRecords = {
  readonly [Stream in HealthStream]: {
    readonly stream: Stream;
    readonly operation: HealthOperation<HealthStreamSamples[Stream]>;
  };
}[HealthStream];

export type HealthBatch = Omit<CursorChange, "operation" | "stream"> &
  HealthRecords & {
    readonly expectedSettingsRevision: number;
  };

export type HealthConnectionOperation =
  | (Extract<ConnectionChange, { kind: "connect" }> & {
      readonly expectedSettingsRevision: number;
    })
  | Exclude<ConnectionChange, { kind: "connect" }>;

export interface HealthConnectionView {
  readonly connection: HealthConnection | null;
  readonly settingsRevision: number;
  readonly state: "available";
  readonly storageGranted: boolean;
}

export interface HealthStatusView extends HealthConnectionView {
  readonly lastImportedAt: string | null;
}

export const viewHealthConnection = (
  connection: HealthConnection | null,
  settings: CompanionSettings
): HealthConnectionView => ({
  connection:
    !settings.storage?.granted &&
    connection !== null &&
    connection.phase !== "disconnected"
      ? { ...connection, cursors: [] }
      : connection,
  settingsRevision: settings.revision,
  state: "available",
  storageGranted: settings.storage?.granted ?? false,
});

export const appleHealthSourceRevision = (
  connection: HealthConnection | null
) => {
  if (connection === null) {
    return null;
  }

  let revision = 0;

  if (connection.phase !== "disconnected") {
    for (const cursor of connection.cursors) {
      revision += cursor.revision;
    }
  }

  return `${connection.generation}:${revision}`;
};
