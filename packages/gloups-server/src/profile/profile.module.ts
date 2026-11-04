import { Module } from '@nestjs/common';
import { ProfileController } from './profile.controller';
import { ProfileService } from './profile.service';
import { QuotaService } from '../quota/quota.service';
import { PhotoStorageService } from '../analysis/photo-storage.service';

@Module({
  controllers: [ProfileController],
  providers: [ProfileService, QuotaService, PhotoStorageService],
})
export class ProfileModule {}
