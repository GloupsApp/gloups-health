import { appleHealthBatchSchema } from "@gloups/contracts";
import type { AppleHealthConnectionView } from "@gloups/contracts";
import { createAppleHealthClient } from "@gloups/contracts/client";
import { randomUUID } from "expo-crypto";
import * as SecureStore from "expo-secure-store";

import { appleHealth } from "./apple-health";
import type { HealthStream } from "./apple-health";
import { apiUrl, captureAccountSession } from "./auth-client";
import { observedFetch } from "./telemetry";

type Available = Extract<AppleHealthConnectionView, { state: "available" }>;

type Connected = Exclude<
  NonNullable<Available["connection"]>,
  { phase: "disconnected" }
>;

export const healthStreams = [
  "sleep",
  "steps",
  "active_energy",
  "exercise",
  "workout",
] as const;

export const openHealthSession = async (
  accountId: string,
  signal: AbortSignal
) => {
  const assertCurrent = await captureAccountSession(accountId, signal);

  const client = createAppleHealthClient(apiUrl, assertCurrent, {
    fetch: observedFetch,
  });

  return { assertCurrent, client, signal };
};

export type ImportContext = Awaited<ReturnType<typeof openHealthSession>>;

const deviceKey = "gloups.apple-health.device";
let installation: Promise<string> | undefined;

const loadDevice = async () => {
  const stored = await SecureStore.getItemAsync(deviceKey);

  if (stored) {
    return stored;
  }

  const id = randomUUID();
  await SecureStore.setItemAsync(deviceKey, id);

  return id;
};

export const healthDevice = async () => {
  installation ??= loadDevice();

  try {
    return await installation;
  } catch (error) {
    installation = undefined;
    throw error;
  }
};

const readHealthBatch = async (
  source: NonNullable<typeof appleHealth>,
  stream: HealthStream,
  since: string,
  anchor: string | null
) => {
  const batch = await source.readChanges(stream, since, anchor, false);

  if (batch.state === "changes") {
    return { batch, replaceSince: null };
  }

  const replaceSince = new Date(
    Date.now() - 7 * 24 * 60 * 60 * 1000
  ).toISOString();

  const recovered = await source.readChanges(stream, replaceSince, null, true);

  if (recovered.state === "expired" || recovered.added.length === 0) {
    throw new Error("Apple Health recovery did not return readable records");
  }

  return { batch: recovered, replaceSince };
};

const pageAnchor = (
  cursor: Connected["cursors"][number] | undefined,
  remaining: number
) =>
  remaining === 32 && cursor?.readable === false
    ? null
    : (cursor?.anchor ?? null);

const syncStream = async (
  context: ImportContext,
  current: Connected,
  settingsRevision: number,
  stream: HealthStream,
  remaining = 32
): Promise<void> => {
  if (appleHealth === null) {
    return;
  }

  if (remaining === 0) {
    throw new Error("Apple Health import has more records");
  }

  const cursor = current.cursors.find(
    (candidate) => candidate.stream === stream
  );

  const since = cursor?.since ?? current.since;
  await context.assertCurrent();

  const { batch, replaceSince } = await readHealthBatch(
    appleHealth,
    stream,
    since,
    pageAnchor(cursor, remaining)
  );

  await context.assertCurrent();

  if (
    !batch.hasMore &&
    cursor?.anchor === batch.anchor &&
    batch.added.length === 0 &&
    batch.removed.length === 0
  ) {
    return;
  }

  const next = await context.client.sync(
    appleHealthBatchSchema.parse({
      added: batch.added,
      anchor: batch.anchor,
      deviceId: current.deviceId,
      expectedRevision: cursor?.revision ?? 0,
      expectedSettingsRevision: settingsRevision,
      generation: current.generation,
      removed: replaceSince === null ? batch.removed : [],
      replaceSince,
      stream,
    }),
    context.signal
  );

  if (batch.hasMore) {
    if (next.state !== "available" || next.connection?.phase !== "active") {
      throw new Error("Apple Health connection changed");
    }

    await syncStream(
      context,
      next.connection,
      settingsRevision,
      stream,
      remaining - 1
    );
  }
};

export const connectHealthDevice = async (
  context: ImportContext,
  status: Available
) => {
  if (appleHealth === null || !status.storageGranted) {
    return status;
  }

  const deviceId = await healthDevice();
  await context.assertCurrent();
  await appleHealth.requestAccess(healthStreams);
  await context.assertCurrent();

  return context.client.changeConnection(
    {
      deviceId,
      expectedGeneration: status.connection?.generation ?? null,
      expectedSettingsRevision: status.settingsRevision,
      kind: "connect",
    },
    context.signal
  );
};

export const syncAppleHealth = async (
  context: ImportContext,
  streams: readonly HealthStream[],
  action: "import" | "read"
) => {
  if (appleHealth === null) {
    return "idle";
  }

  let status = await context.client.connection(context.signal);
  await context.assertCurrent();

  if (status.state !== "available" || !status.storageGranted) {
    return "idle";
  }

  if (status.connection?.phase === "paused") {
    return "paused";
  }

  if (action === "read" && status.connection?.phase !== "active") {
    return "idle";
  }

  const deviceId = await healthDevice();

  if (
    status.connection?.phase === "active" &&
    status.connection.deviceId !== deviceId
  ) {
    return "another_device";
  }

  if (action === "import" && status.connection?.phase !== "active") {
    status = await connectHealthDevice(context, status);
  } else if (action === "import") {
    await context.assertCurrent();
    await appleHealth.requestAccess(streams);
    await context.assertCurrent();
  }

  if (status.state !== "available" || status.connection?.phase !== "active") {
    return "idle";
  }

  const { connection, settingsRevision } = status;
  await Promise.all(
    streams.map((stream) =>
      syncStream(context, connection, settingsRevision, stream)
    )
  );

  return "synced";
};
