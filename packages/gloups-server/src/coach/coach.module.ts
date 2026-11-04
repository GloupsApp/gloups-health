import { Module } from '@nestjs/common';
import { CoachController } from './coach.controller';
import { CoachService } from './coach.service';
import { QuotaService } from '../quota/quota.service';
import { AnalysisModule } from '../analysis/analysis.module';
import { ProgressModule } from '../progress/progress.module';
import { ProgressService } from '../progress/progress.service';
import { DaysModule } from '../days/days.module';
import { MealsModule } from '../meals/meals.module';

@Module({
  imports: [AnalysisModule, ProgressModule, MealsModule, DaysModule],
  controllers: [CoachController],
  providers: [CoachService, QuotaService, ProgressService],
})
export class CoachModule {}
