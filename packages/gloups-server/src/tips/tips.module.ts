import { BadRequestException, Body, Controller, Module, Param, Post } from '@nestjs/common';
import { tipActionSchema, type Meal, type MealTip } from '@mioum/contracts';
import { CurrentUser } from '../auth/current-user.decorator';
import { AiModule } from '../ai/ai.module';
import { DaysModule } from '../days/days.module';
import { MealsModule } from '../meals/meals.module';
import { PrismaModule } from '../prisma/prisma.module';
import { TipsService } from './tips.service';

/** Ways to lighten a meal just logged, and taking one of them. */
@Controller('meals')
export class TipsController {
  constructor(private readonly tips: TipsService) {}

  @Post(':id/tips')
  async suggest(@CurrentUser() userId: string, @Param('id') id: string): Promise<{ tips: MealTip[] }> {
    return { tips: await this.tips.suggest(userId, id) };
  }

  @Post(':id/tips/apply')
  async apply(@CurrentUser() userId: string, @Param('id') id: string, @Body() body: unknown): Promise<Meal> {
    const parsed = tipActionSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('invalid_body');
    return this.tips.apply(userId, id, parsed.data);
  }
}

@Module({
  imports: [PrismaModule, AiModule, DaysModule, MealsModule],
  controllers: [TipsController],
  providers: [TipsService],
})
export class TipsModule {}
