import { BadRequestException, Body, Controller, Get, NotFoundException, Param, Post, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { pipeline } from 'node:stream/promises';
import { z } from 'zod';
import { mealTypeSchema, type Meal } from '@mioum/contracts';
import { CurrentUser } from '../auth/current-user.decorator';
import { CatalogService, type ProductView } from './catalog.service';
import { CatalogImagesService } from './images.service';
import { Public } from '../auth/public.decorator';
import { OfflineCatalogService, type OfflineManifest } from './offline.service';
import { isValidBarcode, type Alternative } from './openfoodfacts';

const logSchema = z.object({
  requestId: z.string().min(8).max(64).optional(),
  barcode: z.string(),
  grams: z.number().positive().max(5000),
  eatenAt: z.coerce.date().optional(),
  mealType: mealTypeSchema.optional(),
});

@Controller('catalog')
export class CatalogController {
  constructor(
    private readonly catalog: CatalogService,
    private readonly offline: OfflineCatalogService,
    private readonly images: CatalogImagesService,
  ) {}

  @Get('offline/manifest')
  async manifest(): Promise<OfflineManifest> {
    return this.offline.manifest();
  }

  /**
   * Streamed rather than loaded: the file is tens of megabytes and several
   * phones may pull it at once.
   */
  @Get('offline/catalog.sqlite')
  async download(@Res() response: Response): Promise<void> {
    const manifest = await this.offline.manifest();
    // Stored gzipped and declared as such, so the phone's HTTP stack inflates
    // it and no gzip implementation has to ship in the app.
    response.setHeader('content-type', 'application/vnd.sqlite3');
    response.setHeader('content-encoding', 'gzip');
    response.setHeader('content-length', String(manifest.bytes));
    response.setHeader('cache-control', 'private, max-age=3600');
    await pipeline(await this.offline.stream(), response);
  }

  /** The changes since the build before, gzipped JSON, for a phone that holds it. */
  @Get('offline/delta.json')
  async delta(@Res() response: Response): Promise<void> {
    const manifest = await this.offline.manifest();
    if (manifest.delta === null) throw new NotFoundException('delta_not_built');
    response.setHeader('content-type', 'application/json');
    response.setHeader('content-encoding', 'gzip');
    response.setHeader('content-length', String(manifest.delta.bytes));
    response.setHeader('cache-control', 'private, max-age=3600');
    await pipeline(await this.offline.streamDelta(), response);
  }

  /** Products by name, out of the French export kept in our own database. */
  @Get('search')
  async search(@Query('q') query?: string): Promise<{ products: ProductView[] }> {
    const trimmed = (query ?? '').trim();
    if (trimmed.length < 2) throw new BadRequestException('query_too_short');

    const products = await this.catalog.search(trimmed);
    // Their pictures are pulled while the person reads the names.
    this.images.warm(products.filter((one) => one.imageUrl !== null).map((one) => one.barcode));
    return { products };
  }

  /**
   * A packaging shot, held here after the first person asks for it: it is
   * public photography, so it travels without a token and is cached hard.
   */
  @Public()
  @Get('image/:code')
  async image(
    @Param('code') code: string,
    @Query('size') size: string | undefined,
    @Res() response: Response,
  ): Promise<void> {
    if (!isValidBarcode(code)) throw new BadRequestException('invalid_barcode');

    response.setHeader('content-type', 'image/jpeg');
    response.setHeader('cache-control', 'public, max-age=2592000, immutable');
    await pipeline(await this.images.stream(code, size === 'full'), response);
  }

  @Get('barcode/:code')
  async lookup(@Param('code') code: string): Promise<ProductView> {
    if (!isValidBarcode(code)) throw new BadRequestException('invalid_barcode');
    return this.catalog.lookup(code);
  }

  @Get('barcode/:code/alternatives')
  async alternatives(@Param('code') code: string): Promise<Alternative[]> {
    if (!isValidBarcode(code)) throw new BadRequestException('invalid_barcode');
    return this.catalog.alternatives(code);
  }

  @Post('log')
  async log(
    @CurrentUser() userId: string,
    @Body() body: unknown,
  ): Promise<{ meal: Meal }> {
    const parsed = logSchema.safeParse(body);
    if (!parsed.success || !isValidBarcode(parsed.data.barcode)) {
      throw new BadRequestException('invalid_body');
    }

    return this.catalog.logProduct({
      userId,
      requestId: parsed.data.requestId,
      barcode: parsed.data.barcode,
      grams: parsed.data.grams,
      eatenAt: parsed.data.eatenAt ?? new Date(),
      mealType: parsed.data.mealType,
    });
  }
}
