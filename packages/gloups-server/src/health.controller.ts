import { Public } from "@api/public-route.decorator";
import { DATABASE_READY } from "@database/database-readiness.port";
import { Controller, Get, Inject, SerializeOptions } from "@nestjs/common";
import { z } from "zod";

const healthResponseSchema = z.strictObject({ status: z.literal("ok") });

@Controller("healthz")
export class HealthController {
  private readonly ready: () => Promise<void>;

  constructor(@Inject(DATABASE_READY) ready: () => Promise<void>) {
    this.ready = ready;
  }

  @Get()
  @Public()
  @SerializeOptions({ schema: healthResponseSchema })
  async get() {
    await this.ready();

    return { status: "ok" };
  }
}
