import { Module } from '@nestjs/common';
import { MealsController } from './meals.controller';
import { MealsService } from './meals.service';
import { QuotaService } from '../quota/quota.service';
import { PhotoStorageService } from '../analysis/photo-storage.service';

@Module({
  controllers: [MealsController],
  providers: [MealsService, QuotaService, PhotoStorageService],
  exports: [MealsService],
})
export class MealsModule {}
