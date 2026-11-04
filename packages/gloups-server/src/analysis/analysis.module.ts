import { Module } from '@nestjs/common';
import { AnalysisController } from './analysis.controller';
import { AnalysisService } from './analysis.service';
import { PhotoController } from './photo.controller';
import { PhotoAnalysisService } from './photo-analysis.service';
import { PhotoStorageService } from './photo-storage.service';
import { QuotaService } from '../quota/quota.service';

@Module({
  controllers: [AnalysisController, PhotoController],
  providers: [AnalysisService, PhotoAnalysisService, PhotoStorageService, QuotaService],
  exports: [AnalysisService, PhotoAnalysisService],
})
export class AnalysisModule {}
