import { Controller, Get, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ConfigModule } from '@nestjs/config';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { PrismaModule } from './prisma/prisma.module';
import { AuthModule } from './auth/auth.module';
import { AuthGuard } from './auth/auth.guard';
import { Public } from './auth/public.decorator';
import { DaysModule } from './days/days.module';
import { PlannedModule } from './planned/planned.module';
import { IdeasModule } from './ideas/ideas.module';
import { BatchModule } from './batch/batch.module';
import { WeekModule } from './week/week.module';
import { TipsModule } from './tips/tips.module';
import { ShoppingModule } from './shopping/shopping.module';
import { AiModule } from './ai/ai.module';
import { AnalysisModule } from './analysis/analysis.module';
import { MealsModule } from './meals/meals.module';
import { CatalogModule } from './catalog/catalog.module';
import { HealthModule } from './health/health.module';
import { ProgressModule } from './progress/progress.module';
import { CoachModule } from './coach/coach.module';
import { ProfileModule } from './profile/profile.module';
import { BillingModule } from './billing/billing.module';
import { FavoritesModule } from './favorites/favorites.module';
import { PrivacyModule } from './privacy.module';
import { ObjectiveModule } from './objective/objective.module';

@Controller('health')
export class HealthController {
  @Public()
  @Get()
  check(): { status: string } {
    return { status: 'ok' };
  }
}

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    // Anonymous sign-up is unauthenticated by design, so it needs a ceiling of
    // its own or one script can mint accounts all day.
    ThrottlerModule.forRoot({
      throttlers: [
        { name: 'short', ttl: 60_000, limit: 60 },
        { name: 'long', ttl: 3_600_000, limit: 600 },
      ],
      // The end-to-end suite signs a fresh user in for nearly every case, which
      // is exactly what the limit exists to stop in production.
      skipIf: () => process.env.NODE_ENV === 'test',
    }), PrismaModule, AuthModule, AiModule, DaysModule, AnalysisModule, MealsModule, CatalogModule, HealthModule, ProgressModule, CoachModule, ProfileModule, BillingModule, FavoritesModule, PrivacyModule, ObjectiveModule, PlannedModule, IdeasModule, BatchModule, WeekModule, TipsModule, ShoppingModule],
  controllers: [HealthController],
  // Authentication first, so a limit can count per person rather than per IP.
  providers: [
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_GUARD, useClass: ThrottlerGuard },
  ],
})
export class AppModule {}
