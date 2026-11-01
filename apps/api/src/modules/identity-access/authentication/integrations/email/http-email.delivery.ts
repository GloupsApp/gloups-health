import type { ApiConfig } from "@api/config";
import { emailMessageSchema } from "@authentication/email-message.contract";
import type { EmailMessage } from "@authentication/email-message.contract";
import { z } from "zod";

export interface EmailDelivery {
  deliver: (message: EmailMessage) => Promise<void>;
}

export class HttpEmailDelivery implements EmailDelivery {
  private readonly config: ApiConfig;
  constructor(config: ApiConfig) {
    this.config = config;
  }
  async deliver(message: EmailMessage) {
    try {
      const parsed = emailMessageSchema.parse(message);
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
    } catch {
      process.stderr.write("AUTH_EMAIL_DELIVERY_FAILED\n");
      throw new Error("Email delivery unavailable");
    }
  }
}
