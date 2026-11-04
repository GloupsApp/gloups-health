import { BadRequestException, Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import type { DaySummary, Meal } from '@mioum/contracts';
import { CurrentUser } from '../auth/current-user.decorator';
import { DaysService } from './days.service';
import { hungerLevelSchema, isoDateSchema } from '@mioum/contracts';
import { z } from 'zod';

const hungerSchema = z.object({ level: hungerLevelSchema });
/** A snack is never missed: only a meal can be said to be skipped. */
const fastedSchema = z.object({
  mealType: z.enum(['breakfast', 'lunch', 'dinner']),
  fasted: z.boolean(),
});

@Controller('days')
export class DaysController {
  constructor(private readonly days: DaysService) {}

  /** One evening's answer about the day that is ending. */
  @Post('hunger')
  @HttpCode(204)
  async hunger(@CurrentUser() userId: string, @Body() body: unknown): Promise<void> {
    const parsed = hungerSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('invalid_body');
    await this.days.setHunger(userId, parsed.data.level);
  }

  /** A meal of that day said to have been skipped, or taken back. */
  @Post(':date/fasted')
  @HttpCode(204)
  async fasted(
    @CurrentUser() userId: string,
    @Param('date') date: string,
    @Body() body: unknown,
  ): Promise<void> {
    const parsed = fastedSchema.safeParse(body);
    if (!isoDateSchema.safeParse(date).success || !parsed.success) throw new BadRequestException('invalid_body');
    await this.days.setFasted(userId, date, parsed.data.mealType, parsed.data.fasted);
  }

  /**
   * The journal beyond today, newest first. Paged rather than by day so
   * scrolling back does not mean one request per empty day.
   */
  @Get()
  async history(
    @CurrentUser() userId: string,
    @Query('before') before?: string,
    @Query('limit') limit?: string,
    @Query('q') query?: string,
  ): Promise<{ meals: Meal[]; nextBefore: string | null; objectives: Record<string, number> }> {
    const cursor = before === undefined ? undefined : new Date(before);
    if (cursor !== undefined && Number.isNaN(cursor.getTime())) {
      throw new BadRequestException('invalid_cursor');
    }

    return this.days.history(userId, {
      before: cursor,
      limit: Math.min(100, Math.max(10, Number(limit ?? '30') || 30)),
      query: query === undefined || query.trim().length < 2 ? undefined : query.trim(),
    });
  }

  @Get(':date')
  async getDay(@CurrentUser() userId: string, @Param('date') date: string): Promise<DaySummary> {
    if (!isoDateSchema.safeParse(date).success) {
      throw new BadRequestException('invalid_date');
    }
    return this.days.getDay(userId, date);
  }
}
