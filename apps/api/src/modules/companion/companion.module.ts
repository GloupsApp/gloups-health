import { createHash } from "node:crypto";

import { AccountsModule } from "@accounts/accounts.module";
import { ApplyCompanionHandler } from "@companion/apply-companion.handler";
import { ApplyCompanionService } from "@companion/apply-companion.service";
import { CompanionQueryService } from "@companion/companion-query.service";
import { CompanionReader } from "@companion/companion-reader.port";
import { CompanionWriter } from "@companion/companion-writer.port";
import { CompanionController } from "@companion/companion.controller";
import { DrizzleCompanionRepository } from "@companion/drizzle-companion.repository";
import { GetCompanionCommandHandler } from "@companion/get-companion-command.handler";
import { GetCompanionDayHandler } from "@companion/get-companion-day.handler";
import { GetCompanionSettingsHandler } from "@companion/get-companion-settings.handler";
import { Module, StandardSchemaValidationPipe } from "@nestjs/common";

@Module({
  controllers: [CompanionController],
  exports: [],
  imports: [AccountsModule],
  providers: [
    StandardSchemaValidationPipe,
    DrizzleCompanionRepository,
    { provide: CompanionReader, useExisting: DrizzleCompanionRepository },
    { provide: CompanionWriter, useExisting: DrizzleCompanionRepository },
    {
      inject: [CompanionReader],
      provide: CompanionQueryService,
      useFactory: (reader: CompanionReader) =>
        new CompanionQueryService(reader),
    },
    {
      inject: [CompanionWriter],
      provide: ApplyCompanionService,
      useFactory: (writer: CompanionWriter) =>
        new ApplyCompanionService(
          writer,
          () => new Date(),
          (value) => createHash("sha256").update(value).digest("hex")
        ),
    },
    ApplyCompanionHandler,
    GetCompanionSettingsHandler,
    GetCompanionDayHandler,
    GetCompanionCommandHandler,
  ],
})
export class CompanionModule {}
