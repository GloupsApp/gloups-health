import { Module } from '@nestjs/common';
import { CatalogController } from './catalog.controller';
import { CatalogService } from './catalog.service';
import { PhotoStorageService } from '../analysis/photo-storage.service';
import { OfflineCatalogService } from './offline.service';
import { CatalogImagesService } from './images.service';
import { ProductMacrosService } from './macros.service';
import { AiModule } from '../ai/ai.module';

@Module({
  imports: [AiModule],
  controllers: [CatalogController],
  providers: [
    CatalogService,
    PhotoStorageService,
    OfflineCatalogService,
    CatalogImagesService,
    ProductMacrosService,
  ],
})
export class CatalogModule {}
