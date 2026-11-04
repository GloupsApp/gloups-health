import type { MovementSample } from "@companion/domain/apple-health-movement";
import type {
  HealthBatch,
  HealthOperation,
  HealthRecords,
} from "@companion/domain/apple-health-sync";
import { readBoundedJson } from "@companion/http/companion-json";
import { appleHealthBatchSchema } from "@gloups/shared/contracts";
import type { AppleHealthBatch } from "@gloups/shared/contracts";
import { BadRequestException } from "@nestjs/common";
import type { NodeRequest } from "@nestjs/platform-node";

const healthOperation = <Sample>(
  added: readonly Sample[],
  { removed, replaceSince }: Pick<AppleHealthBatch, "removed" | "replaceSince">
): HealthOperation<Sample> => {
  if (replaceSince === null) {
    return { added, kind: "delta", removed };
  }

  const [first, ...rest] = added;

  if (first === undefined) {
    throw new BadRequestException();
  }

  return {
    added: [first, ...rest],
    kind: "replace_window",
    since: replaceSince,
  };
};

const movementOperation = <Stream extends MovementSample["kind"]>(
  added: readonly MovementSample[],
  stream: Stream,
  batch: AppleHealthBatch
) => {
  if (
    !added.every(
      (sample): sample is Extract<MovementSample, { kind: Stream }> =>
        sample.kind === stream
    )
  ) {
    throw new BadRequestException();
  }

  return healthOperation(added, batch);
};

const healthRecords = (batch: AppleHealthBatch): HealthRecords => {
  const { added, stream } = batch;

  switch (stream) {
    case "sleep": {
      return { operation: healthOperation(added, batch), stream };
    }

    case "workout": {
      return { operation: healthOperation(added, batch), stream };
    }

    case "steps": {
      return { operation: movementOperation(added, stream, batch), stream };
    }

    case "exercise": {
      return { operation: movementOperation(added, stream, batch), stream };
    }

    case "active_energy": {
      return { operation: movementOperation(added, stream, batch), stream };
    }

    default: {
      const exhaustive: never = stream;

      return exhaustive;
    }
  }
};

export const readAppleHealthBatch = async (
  request: NodeRequest
): Promise<HealthBatch> => {
  const batch = await readBoundedJson(
    request,
    2 * 1024 * 1024,
    appleHealthBatchSchema
  );

  const {
    anchor,
    deviceId,
    expectedRevision,
    expectedSettingsRevision,
    generation,
  } = batch;

  return {
    ...healthRecords(batch),
    anchor,
    deviceId,
    expectedRevision,
    expectedSettingsRevision,
    generation,
  };
};
