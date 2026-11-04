import { Module } from '@nestjs/common';
import { DaysController } from './days.controller';
import { DaysService } from './days.service';
import { ObjectiveModule } from '../objective/objective.module';
import { PlannedModule } from '../planned/planned.module';

@Module({
  imports: [ObjectiveModule, PlannedModule],
  controllers: [DaysController],
  providers: [DaysService],
  exports: [DaysService],
})
export class DaysModule {}
