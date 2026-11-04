import { appleHealthBatchSchema } from "@gloups/shared/contracts";
import type { AppleHealthConnectionView } from "@gloups/shared/contracts";
import {
  AccountApiError,
  createAppleHealthClient,
} from "@gloups/shared/contracts/client";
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
  context: ImportContext,
  source: NonNullable<typeof appleHealth>,
  stream: HealthStream,
  since: string,
  anchor: string | null
) => {
  await context.assertCurrent();
  const changes = await source.readChanges(stream, since, anchor);

  if (changes.state === "delta") {
    return { ...changes, replaceSince: null };
  }

  await context.assertCurrent();

  const replaceSince = new Date(
    Date.now() - 7 * 24 * 60 * 60 * 1000
  ).toISOString();

  const recovered = await source.recoverChanges(stream, replaceSince);

  return { ...recovered, replaceSince };
};

const hasNewPage = (
  batch: Awaited<ReturnType<typeof readHealthBatch>>,
  anchor: string | undefined
) =>
  batch.state === "replacement" ||
  batch.hasMore ||
  batch.anchor !== anchor ||
  batch.added.length > 0 ||
  batch.removed.length > 0;

const pageLimit = 32;

type StreamResult =
  | { state: "unchanged" | "written"; stream: HealthStream }
  | {
      needsAuthentication: boolean;
      needsRefresh: boolean;
      state: "failed";
      stream: HealthStream;
    };

export const streamNeedsRefresh = (result: StreamResult) =>
  result.state === "written" ||
  (result.state === "failed" && result.needsRefresh);

const pageAnchor = (
  cursor: Connected["cursors"][number] | undefined,
  remaining: number
) =>
  remaining === pageLimit && cursor?.readable === false
    ? null
    : (cursor?.anchor ?? null);

const syncStream = async (
  context: ImportContext,
  source: NonNullable<typeof appleHealth>,
  connection: Connected,
  settingsRevision: number,
  stream: HealthStream,
  remaining = pageLimit,
  wrotePage = false
): Promise<StreamResult> => {
  let writeAttempted = wrotePage;

  try {
    if (remaining === 0) {
      throw new Error("Apple Health import has more records");
    }

    const cursor = connection.cursors.find(
      (candidate) => candidate.stream === stream
    );

    const batch = await readHealthBatch(
      context,
      source,
      stream,
      cursor?.since ?? connection.since,
      pageAnchor(cursor, remaining)
    );

    await context.assertCurrent();

    if (!hasNewPage(batch, cursor?.anchor)) {
      return { state: wrotePage ? "written" : "unchanged", stream };
    }

    const command = appleHealthBatchSchema.parse({
      added: batch.added,
      anchor: batch.anchor,
      deviceId: connection.deviceId,
      expectedRevision: cursor?.revision ?? 0,
      expectedSettingsRevision: settingsRevision,
      generation: connection.generation,
      removed: batch.state === "delta" ? batch.removed : [],
      replaceSince: batch.replaceSince,
      stream: batch.stream,
    });

    writeAttempted = true;
    const next = await context.client.sync(command, context.signal);
    await context.assertCurrent();

    if (batch.state === "replacement" || !batch.hasMore) {
      return { state: "written", stream };
    }

    if (next.state !== "available" || next.connection?.phase !== "active") {
      throw new Error("Apple Health connection changed");
    }

    return syncStream(
      context,
      source,
      next.connection,
      settingsRevision,
      stream,
      remaining - 1,
      true
    );
  } catch (error) {
    return {
      needsAuthentication:
        error instanceof AccountApiError && error.status === 401,
      needsRefresh: writeAttempted,
      state: "failed",
      stream,
    };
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

type SyncResult =
  | { state: "idle" | "paused" | "another_device" }
  | { state: "completed"; streams: StreamResult[] };

export const syncAppleHealth = async (
  context: ImportContext,
  current: AppleHealthConnectionView,
  {
    streams,
    action,
  }: { streams: readonly HealthStream[]; action: "import" | "read" }
): Promise<SyncResult> => {
  if (
    appleHealth === null ||
    current.state !== "available" ||
    !current.storageGranted
  ) {
    return { state: "idle" };
  }

  const source = appleHealth;
  let status = current;

  if (status.connection?.phase === "paused") {
    return { state: "paused" };
  }

  if (action === "read" && status.connection?.phase !== "active") {
    return { state: "idle" };
  }

  const deviceId = await healthDevice();
  await context.assertCurrent();

  if (
    status.connection?.phase === "active" &&
    status.connection.deviceId !== deviceId
  ) {
    return { state: "another_device" };
  }

  if (action === "import" && status.connection?.phase !== "active") {
    const connected = await connectHealthDevice(context, status);

    if (connected.state !== "available") {
      return { state: "idle" };
    }

    status = connected;
  } else if (action === "import") {
    await source.requestAccess(streams);
    await context.assertCurrent();
  }

  if (status.connection?.phase !== "active") {
    return { state: "idle" };
  }

  const { connection, settingsRevision } = status;

  const results = await Promise.all(
    streams.map((stream) =>
      syncStream(context, source, connection, settingsRevision, stream)
    )
  );

  await context.assertCurrent();

  return { state: "completed", streams: results };
};
