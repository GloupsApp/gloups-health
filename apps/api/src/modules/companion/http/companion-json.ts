import type { CommandRequest } from "@api/application/command-request";
import type { CompanionCommand } from "@companion/application/companion-command";
import { ObservationTime } from "@companion/domain/observation-time";
import { companionCommandSchema } from "@gloups/contracts";
import { BadRequestException, PayloadTooLargeException } from "@nestjs/common";
import type { NodeRequest } from "@nestjs/platform-node";
import type { ZodType } from "zod";

export const readBoundedJson = async <Output>(
  request: NodeRequest,
  bodyLimit: number,
  schema: ZodType<Output>
): Promise<Output> => {
  if (Number(request.headers["content-length"] ?? 0) > bodyLimit) {
    throw new PayloadTooLargeException();
  }

  if (
    request.headers["content-type"]?.split(";")[0]?.trim() !==
    "application/json"
  ) {
    throw new BadRequestException();
  }

  const timeout = setTimeout(() => request.destroy(), 5000);
  timeout.unref();
  const iterator = request.iterator({ destroyOnReturn: false });
  let body: unknown;

  try {
    const chunks: Buffer[] = [];
    let size = 0;

    for await (const chunk of iterator) {
      const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
      size += bytes.length;

      if (size > bodyLimit) {
        request.resume();
        throw new PayloadTooLargeException();
      }

      chunks.push(bytes);
    }

    body = JSON.parse(Buffer.concat(chunks).toString("utf-8"));
  } catch (error) {
    if (error instanceof PayloadTooLargeException) {
      throw error;
    }

    throw new BadRequestException();
  } finally {
    clearTimeout(timeout);
    await iterator.return?.();
  }

  return schema.parse(body);
};

export const readCompanionCommand = async (
  request: NodeRequest
): Promise<CommandRequest<CompanionCommand>> => {
  const { requestId, ...payload } = await readBoundedJson(
    request,
    4096,
    companionCommandSchema
  );

  if (
    payload.kind === "settings" ||
    payload.kind === "delete_check_in" ||
    payload.kind === "delete_meal"
  ) {
    return { payload, requestId };
  }

  if (payload.kind === "create_meal" || payload.kind === "edit_meal") {
    const { calendarDate, consumedAt, timeZone, nutrition, ...fields } =
      payload;

    const observationTime = ObservationTime.create({
      calendarDate,
      observedAt: new Date(consumedAt),
      timeZone,
    });

    if (observationTime === null) {
      throw new BadRequestException();
    }

    const entry = nutrition === undefined ? fields : { ...fields, nutrition };

    return { payload: { ...entry, observationTime }, requestId };
  }

  const { note, ...fields } = payload;
  const optionalNote = note === undefined ? {} : { note };

  if (fields.kind === "edit_check_in") {
    return { payload: { ...fields, ...optionalNote }, requestId };
  }

  const { calendarDate, observedAt, timeZone, ...create } = fields;

  const observationTime = ObservationTime.create({
    calendarDate,
    observedAt: new Date(observedAt),
    timeZone,
  });

  if (observationTime === null) {
    throw new BadRequestException();
  }

  return {
    payload: { ...create, ...optionalNote, observationTime },
    requestId,
  };
};
