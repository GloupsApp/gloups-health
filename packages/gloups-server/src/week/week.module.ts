import { BadRequestException, Body, Controller, Logger, Module, Post, Res } from '@nestjs/common';
import type { Response } from 'express';
import { weekRequestSchema } from '@mioum/contracts';
import { CurrentUser } from '../auth/current-user.decorator';
import { AiModule } from '../ai/ai.module';
import { pipeEvents } from '../ai/sse';
import { DaysModule } from '../days/days.module';
import { PlannedModule } from '../planned/planned.module';
import { PrismaModule } from '../prisma/prisma.module';
import { QuotaService } from '../quota/quota.service';
import { WeekService } from './week.service';

/** The week's meals, asked for at once by someone who cooks day by day. */
@Controller('week')
export class WeekController {
  private readonly logger = new Logger(WeekController.name);

  constructor(private readonly week: WeekService) {}

  /** Server-sent events: each meal shows, already planned, as it is written. */
  @Post()
  async plan(@CurrentUser() userId: string, @Body() body: unknown, @Res() response: Response): Promise<void> {
    const parsed = weekRequestSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('invalid_body');
    await pipeEvents(this.week.plan(userId, parsed.data), response, this.logger);
  }
}

@Module({
  imports: [PrismaModule, AiModule, DaysModule, PlannedModule],
  controllers: [WeekController],
  providers: [WeekService, QuotaService],
})
export class WeekModule {}
