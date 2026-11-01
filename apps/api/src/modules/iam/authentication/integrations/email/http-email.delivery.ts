import { ApiConfig } from "@api/config";
import { emailMessageSchema } from "@authentication/email-message.contract";
import type { EmailMessage } from "@authentication/email-message.contract";
import { Inject, Injectable } from "@nestjs/common";
import { OperationalTelemetry } from "@observability/public";
import { z } from "zod";

@Injectable()
export class HttpEmailDelivery {
  private readonly config: ApiConfig;
  private readonly telemetry: OperationalTelemetry;
  constructor(
    @Inject(ApiConfig) config: ApiConfig,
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

          const response = await fetch(this.config.EMAIL_DELIVERY_URL, {
            body: JSON.stringify(payload),
            headers: {
              authorization: `Bearer ${this.config.EMAIL_DELIVERY_TOKEN}`,
              "content-type": "application/json",
            },
            method: "POST",
            redirect: "error",
            signal: AbortSignal.timeout(5000),
          });

          if (!response.ok) {
            throw new Error("Email delivery unavailable");
          }

          const result = await response.json();

          if (resend) {
            z.object({ id: z.uuid() }).parse(result);
          } else {
            z.strictObject({ accepted: z.literal(true) }).parse(result);
          }
        }
      );
    } catch {
      throw new Error("Email delivery unavailable");
    }
  }
}
