import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Logger,
  Module,
  Param,
  Post,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import { batchRequestSchema, type Batch } from '@mioum/contracts';
import { z } from 'zod';
import { CurrentUser } from '../auth/current-user.decorator';
import { AiModule } from '../ai/ai.module';
import { pipeEvents } from '../ai/sse';
import { DaysModule } from '../days/days.module';
import { PrismaModule } from '../prisma/prisma.module';
import { QuotaService } from '../quota/quota.service';
import { BatchService } from './batch.service';

const swapSchema = z.object({ recipe: z.number().int().nonnegative() });

/** One session in the kitchen that fills the boxes of the days after it. */
@Controller('batch')
export class BatchController {
  private readonly logger = new Logger(BatchController.name);

  constructor(private readonly batch: BatchService) {}

  /** Server-sent events: each dish shows as it is written, the boxes come last. */
  @Post()
  async compose(
    @CurrentUser() userId: string,
    @Body() body: unknown,
    @Res() response: Response,
  ): Promise<void> {
    const parsed = batchRequestSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('invalid_body');

    await pipeEvents(this.batch.compose(userId, parsed.data), response, this.logger);
  }

  /** The same stream, rewritten around one new dish. */
  @Post(':id/swap')
  async swap(
    @CurrentUser() userId: string,
    @Param('id') id: string,
    @Body() body: unknown,
    @Res() response: Response,
  ): Promise<void> {
    const parsed = swapSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('invalid_body');
    await pipeEvents(this.batch.swap(userId, id, parsed.data.recipe), response, this.logger);
  }

  @Get('draft')
  async draft(@CurrentUser() userId: string): Promise<{ batch: Batch | null }> {
    return { batch: await this.batch.draft(userId) };
  }

  @Get('current')
  async current(@CurrentUser() userId: string): Promise<{ batch: Batch | null }> {
    return { batch: await this.batch.current(userId) };
  }

  @Post(':id/confirm')
  async confirm(@CurrentUser() userId: string, @Param('id') id: string): Promise<Batch> {
    return this.batch.confirm(userId, id);
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@CurrentUser() userId: string, @Param('id') id: string): Promise<void> {
    await this.batch.remove(userId, id);
  }
}

@Module({
  imports: [PrismaModule, AiModule, DaysModule],
  controllers: [BatchController],
  providers: [BatchService, QuotaService],
})
export class BatchModule {}
