import { API_CONFIG } from "@api/api-config.module";
import type { ApiConfig } from "@api/config";
import { emailMessageSchema } from "@authentication/email-message.contract";
import type { EmailMessage } from "@authentication/email-message.contract";
import { Inject, Injectable } from "@nestjs/common";
import { HttpClient } from "@nestjs/http-client";
import { OperationalTelemetry } from "@observability/public";
import { z } from "zod";

@Injectable()
export class HttpEmailDelivery {
  private readonly config: ApiConfig;
  private readonly telemetry: OperationalTelemetry;
  private readonly client = new HttpClient({
    interceptors: [
      async (request, send) => {
        const response = await send(request);

        if (!response.ok) {
          throw new Error("Email provider rejected delivery");
        }

        return response;
      },
    ],
    redirect: "error",
    retry: false,
    timeout: 5000,
  });

  constructor(
    @Inject(API_CONFIG) config: ApiConfig,
    @Inject(OperationalTelemetry) telemetry: OperationalTelemetry
  ) {
    this.config = config;
    this.telemetry = telemetry;
  }
  async deliver(message: EmailMessage) {
    try {
      const parsed = emailMessageSchema.parse(message);

      return await this.telemetry.dependency(
        {
          dependency: "email",
          operation: parsed.kind,
          provider: this.config.EMAIL_DELIVERY_PROVIDER,
        },
        async () => {
          const resend = this.config.EMAIL_DELIVERY_PROVIDER === "resend";

          const payload = resend
            ? {
                from: this.config.EMAIL_FROM,
                subject:
                  parsed.kind === "verification"
                    ? "Verify your Gloups email"
                    : "Reset your Gloups password",
                text:
                  parsed.kind === "verification"
                    ? `Verify your email address to finish setting up Gloups:\n\n${parsed.url}\n\nThis link expires in one hour. If you did not request it, you can ignore this email.`
                    : `Reset your Gloups password:\n\n${parsed.url}\n\nThis link expires in one hour. If you did not request it, you can ignore this email.`,
                to: [parsed.recipient],
              }
            : parsed;

          const { data } = await this.client.post<unknown>(
            this.config.EMAIL_DELIVERY_URL,
            {
              headers: {
                authorization: `Bearer ${this.config.EMAIL_DELIVERY_TOKEN}`,
              },
              json: payload,
              responseType: "json",
            }
          );

          if (resend) {
            z.object({ id: z.uuid() }).parse(data);
          } else {
            z.strictObject({ accepted: z.literal(true) }).parse(data);
          }
        }
      );
    } catch {
      throw new Error("Email delivery unavailable");
    }
  }
}
