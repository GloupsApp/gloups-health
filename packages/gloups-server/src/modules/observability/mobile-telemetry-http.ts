import { isIP } from "node:net";

import type { ApiConfig } from "@api/config";
import { sendError } from "@api/http-errors.filter";
import { mobileTelemetryBatchSchema } from "@gloups/shared/contracts";
import type { NodeRequest, NodeResponse } from "@nestjs/platform-node";
import type { MobileTelemetry } from "@observability/mobile-telemetry";
import { z } from "zod";

const BODY_LIMIT = 16_384;

const clientAddress = (request: NodeRequest, trustProxy: boolean) => {
  const peer = request.socket.remoteAddress ?? "unknown";

  const forwarded = z
    .string()
    .refine((value) => isIP(value) !== 0)
    .safeParse(request.headers["cf-connecting-ip"]);

  if (
    trustProxy &&
    ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(peer) &&
    forwarded.success
  ) {
    return forwarded.data;
  }

  return peer;
};

export class MobileTelemetryHttp {
  private readonly config: ApiConfig;
  private readonly telemetry: MobileTelemetry;

  constructor(config: ApiConfig, telemetry: MobileTelemetry) {
    this.config = config;
    this.telemetry = telemetry;
  }

  async handle(request: NodeRequest, response: NodeResponse) {
    if (
      !this.telemetry.admit(
        clientAddress(request, this.config.TRUST_CLOUDFLARE_PROXY)
      )
    ) {
      response.setHeader("Retry-After", "60");
      response.setHeader("Connection", "close");
      sendError(response, 429, "RATE_LIMITED");

      return;
    }

    if (
      request.headers["content-type"]?.split(";")[0]?.trim() !==
        "application/json" ||
      Number(request.headers["content-length"] ?? 0) > BODY_LIMIT
    ) {
      response.setHeader("Connection", "close");
      sendError(
        response,
        Number(request.headers["content-length"] ?? 0) > BODY_LIMIT ? 413 : 400,
        "INVALID_REQUEST"
      );

      return;
    }

    const timeout = setTimeout(() => request.destroy(), 5000);
    timeout.unref();
    const iterator = request.iterator({ destroyOnReturn: false });

    try {
      const chunks: Buffer[] = [];
      let size = 0;

      for await (const chunk of iterator) {
        const bytes = Buffer.isBuffer(chunk)
          ? chunk
          : Buffer.from(String(chunk));

        size += bytes.length;

        if (size > BODY_LIMIT) {
          response.setHeader("Connection", "close");
          sendError(response, 413, "INVALID_REQUEST");
          request.resume();

          return;
        }

        chunks.push(bytes);
      }

      const batch = mobileTelemetryBatchSchema.safeParse(
        JSON.parse(Buffer.concat(chunks).toString("utf-8"))
      );

      if (!batch.success) {
        sendError(response, 400, "INVALID_REQUEST");

        return;
      }

      this.telemetry.record(batch.data.events);
      response.status(202).json({ accepted: true });
    } catch {
      if (!response.headersSent && !response.destroyed) {
        sendError(response, 400, "INVALID_REQUEST");
      }
    } finally {
      clearTimeout(timeout);
      await iterator.return?.();
    }
  }
}
