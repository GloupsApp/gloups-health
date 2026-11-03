import type { MovementSample } from "@companion/domain/apple-health-movement";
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
  readonly replaceSince: string | null;
}

export const advanceHealthCursor = (
  current: HealthConnection | null,
  change: CursorChange,
  importedAt: string,
  readRecords: boolean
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

  return {
    ...current,
    cursors: [
      ...current.cursors.filter(({ stream }) => stream !== change.stream),
      {
        anchor: change.anchor,
        importedAt,
        readable: readRecords || (cursor?.readable ?? false),
        revision: change.expectedRevision + 1,
        since: change.replaceSince ?? cursor?.since ?? current.since,
        stream: change.stream,
      },
    ],
  };
};

export type HealthBatch = CursorChange & {
  readonly expectedSettingsRevision: number;
  readonly removed: readonly string[];
} & (
    | { readonly stream: "sleep"; readonly added: readonly SleepSample[] }
    | { readonly stream: "workout"; readonly added: readonly WorkoutSample[] }
    | {
        readonly stream: MovementSample["kind"];
        readonly added: readonly MovementSample[];
      }
  );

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
