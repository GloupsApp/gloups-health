import { BadRequestException, Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { isoDateSchema } from '@mioum/contracts';
import { CurrentUser } from '../auth/current-user.decorator';
import { HealthService, type SyncSummary, type WeighIn } from './health.service';

const syncSchema = z.object({
  activity: z
    .array(
      z.object({
        date: isoDateSchema,
        activeKcal: z.number().int().min(0).max(20000),
        steps: z.number().int().min(0).max(200000),
      }),
    )
    .max(90),
  weights: z
    .array(z.object({ measuredAt: z.coerce.date(), kg: z.number().min(20).max(400) }))
    // Two years of daily readings, what the phone sends on its first sync.
    .max(800),
});

const weightSchema = z.object({
  kg: z.number().min(20).max(400),
  measuredAt: z.coerce.date().optional(),
});
const weightPatchSchema = z.object({ kg: z.number().min(20).max(400) });

@Controller('health')
export class HealthController {
  constructor(private readonly health: HealthService) {}

  @Post('sync')
  async sync(@CurrentUser() userId: string, @Body() body: unknown): Promise<SyncSummary> {
    const parsed = syncSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('invalid_body');
    return this.health.sync(userId, parsed.data);
  }

  @Post('weight')
  async weight(@CurrentUser() userId: string, @Body() body: unknown): Promise<{ ok: true }> {
    const parsed = weightSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('invalid_body');

    await this.health.recordWeight(userId, parsed.data.kg, parsed.data.measuredAt ?? new Date());
    return { ok: true };
  }

  @Get('weight')
  async weightHistory(
    @CurrentUser() userId: string,
    @Query('days') days?: string,
  ): Promise<{ weights: WeighIn[] }> {
    const window = Math.min(365, Math.max(7, Number(days ?? '365') || 365));
    return { weights: await this.health.history(userId, window) };
  }

  @Patch('weight/:id')
  async editWeight(@CurrentUser() userId: string, @Param('id') id: string, @Body() body: unknown): Promise<WeighIn> {
    const parsed = weightPatchSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('invalid_body');
    return this.health.editWeight(userId, id, parsed.data.kg);
  }

  @Delete('weight/:id')
  @HttpCode(204)
  async deleteWeight(@CurrentUser() userId: string, @Param('id') id: string): Promise<void> {
    await this.health.deleteWeight(userId, id);
  }
}
