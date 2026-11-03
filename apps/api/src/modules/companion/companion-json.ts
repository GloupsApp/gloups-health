import { companionCommandSchema } from "@gloups/contracts";
import { BadRequestException, PayloadTooLargeException } from "@nestjs/common";
import type { NodeRequest } from "@nestjs/platform-node";

const BODY_LIMIT = 4096;

export const readCompanionCommand = async (request: NodeRequest) => {
  if (Number(request.headers["content-length"] ?? 0) > BODY_LIMIT) {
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

      if (size > BODY_LIMIT) {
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

  const command = companionCommandSchema.parse(body);

  if (command.kind === "settings" || command.kind === "delete_check_in") {
    return command;
  }

  const { note, ...fields } = command;

  return note === undefined ? fields : { ...fields, note };
};
