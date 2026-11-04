import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Module,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import type { Meal, PlannedMeal } from '@mioum/contracts';
import { isoDateSchema, plannedFromMealSchema, plannedMealInputSchema } from '@mioum/contracts';
import { CurrentUser } from '../auth/current-user.decorator';
import { PrismaModule } from '../prisma/prisma.module';
import { MealsModule } from '../meals/meals.module';
import { PlannedService } from './planned.service';


/** What is decided before it is eaten: the week ahead, slot by slot. */
@Controller('planned')
export class PlannedController {
  constructor(private readonly planned: PlannedService) {}

  @Get()
  async list(
    @CurrentUser() userId: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ): Promise<{ planned: PlannedMeal[] }> {
    if (from === undefined || to === undefined || !isoDateSchema.safeParse(from).success || !isoDateSchema.safeParse(to).success) {
      throw new BadRequestException('invalid_range');
    }
    return { planned: await this.planned.list(userId, from, to) };
  }

  /** Either the figures themselves, or a meal already eaten to copy them from. */
  @Post()
  async plan(@CurrentUser() userId: string, @Body() body: unknown): Promise<PlannedMeal> {
    const fromMeal = plannedFromMealSchema.safeParse(body);
    if (fromMeal.success && isoDateSchema.safeParse(fromMeal.data.date).success) {
      return this.planned.planFromMeal(userId, fromMeal.data);
    }

    const parsed = plannedMealInputSchema.safeParse(body);
    if (!parsed.success || !isoDateSchema.safeParse(parsed.data.date).success) {
      throw new BadRequestException('invalid_body');
    }
    return this.planned.plan(userId, parsed.data);
  }

  /** Starts the days asked for over: nothing planned and not yet eaten is left. */
  @Delete()
  @HttpCode(204)
  async clear(
    @CurrentUser() userId: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ): Promise<void> {
    if (from === undefined || to === undefined || !isoDateSchema.safeParse(from).success || !isoDateSchema.safeParse(to).success) {
      throw new BadRequestException('invalid_range');
    }
    await this.planned.clear(userId, from, to);
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@CurrentUser() userId: string, @Param('id') id: string): Promise<void> {
    await this.planned.remove(userId, id);
  }

  /** Cooked and eaten: the plan turns into a meal of the journal. */
  @Post(':id/eaten')
  async eaten(@CurrentUser() userId: string, @Param('id') id: string): Promise<Meal> {
    return this.planned.eaten(userId, id);
  }
}

@Module({
  imports: [PrismaModule, MealsModule],
  controllers: [PlannedController],
  providers: [PlannedService],
  exports: [PlannedService],
})
export class PlannedModule {}
