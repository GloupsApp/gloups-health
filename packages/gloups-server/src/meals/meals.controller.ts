import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import { randomBytes } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { rename, rm, stat } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import sharp from 'sharp';
import { z } from 'zod';
import { favoriteLineSchema, mealTypeSchema, type Meal } from '@mioum/contracts';
import { CurrentUser } from '../auth/current-user.decorator';
import {
  MealsService,
  type AddItemsResult,
  type CorrectionResult,
  type FrequentMeal,
} from './meals.service';
import { PhotoStorageService, THUMBNAIL_WIDTHS } from '../analysis/photo-storage.service';

const correctSchema = z.object({ text: z.string().min(2).max(300) });
const swapSchema = z.object({ name: z.string().min(1).max(80) });
const resizeSchema = z.object({
  quantity: z.number().positive().max(10000),
  /** Given to say the same portion in other words, not to change it. */
  unit: z.string().min(1).max(24).optional(),
});
const requestIdSchema = z.string().min(8).max(64).optional();
const repeatSchema = z.object({ requestId: requestIdSchema, mealType: mealTypeSchema.optional() }).optional();
const createSchema = z.object({
  requestId: requestIdSchema,
  title: z.string().min(1).max(80).optional(),
  eatenAt: z.coerce.date().optional(),
  mealType: mealTypeSchema.optional(),
  items: z.array(favoriteLineSchema).min(1).max(20),
});
const splitSchema = z.object({ itemIds: z.array(z.string().min(1)).min(1).max(20) });
const scaleSchema = z.object({ size: z.enum(['smaller', 'asIs', 'larger']) });
const cookingSchema = z.object({ fat: z.boolean() });
const eatenSchema = z.object({ share: z.enum(['all', 'quarterLeft', 'halfLeft', 'mostLeft']) });
const addItemsSchema = z.union([
  z.object({ text: z.string().min(2).max(200) }),
  z.object({ items: z.array(favoriteLineSchema).min(1).max(10) }),
]);
const patchSchema = z
  .object({
    mealType: mealTypeSchema.optional(),
    title: z.string().min(1).max(80).optional(),
    eatenAt: z.coerce.date().optional(),
  })
  .refine(
    (patch) =>
      patch.mealType !== undefined || patch.title !== undefined || patch.eatenAt !== undefined,
    { message: 'empty_patch' },
  );

@Controller('meals')
export class MealsController {
  constructor(
    private readonly meals: MealsService,
    private readonly photos: PhotoStorageService,
  ) {}

  @Get('frequent')
  async frequent(@CurrentUser() userId: string): Promise<FrequentMeal[]> {
    return this.meals.frequent(userId);
  }

  @Post()
  async create(
    @CurrentUser() userId: string,
    @Body() body: unknown,
  ): Promise<{ meal: Meal }> {
    const parsed = createSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('invalid_body');
    return this.meals.create(userId, parsed.data);
  }

  @Post(':id/repeat')
  async repeat(
    @CurrentUser() userId: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ): Promise<Meal> {
    const parsed = repeatSchema.safeParse(body);
    return this.meals.repeat(
      userId,
      id,
      new Date(),
      parsed.success ? parsed.data?.requestId : undefined,
      parsed.success ? parsed.data?.mealType : undefined,
    );
  }

  /**
   * Streamed from disk rather than inlined in the meal: a journal of ten meals
   * would otherwise carry ten images in one JSON payload.
   */
  /** The first photo, which is the one a thumbnail asks for. */
  @Get(':id/photo')
  async photo(
    @CurrentUser() userId: string,
    @Param('id') id: string,
    @Query('w') width: string | undefined,
    @Res() response: Response,
  ): Promise<void> {
    await this.send(userId, id, undefined, width, response);
  }

  /** One photo of an occasion noted in several goes. */
  @Get(':id/photos/:photoId')
  async onePhoto(
    @CurrentUser() userId: string,
    @Param('id') id: string,
    @Param('photoId') photoId: string,
    @Query('w') width: string | undefined,
    @Res() response: Response,
  ): Promise<void> {
    await this.send(userId, id, photoId, width, response);
  }

  /**
   * A smaller copy is made on first ask and kept beside the original: a list
   * card never pulls the full photo again. A key never names another picture,
   * so the copy can be cached for good.
   */
  private async send(
    userId: string,
    mealId: string,
    photoId: string | undefined,
    width: string | undefined,
    response: Response,
  ): Promise<void> {
    if (width !== undefined && !THUMBNAIL_WIDTHS.includes(width)) throw new BadRequestException('invalid_width');
    const key = await this.meals.photoKey(userId, mealId, photoId);
    if (key === null) throw new NotFoundException('no_photo');

    const original = this.photos.pathFor(key);
    const path = width === undefined ? original : `${original}.w${width}.jpg`;
    try {
      await stat(path);
    } catch {
      if (path === original) throw new NotFoundException('photo_missing');
      // Written aside and moved, so a reader never opens a half-written copy.
      const part = `${path}.${randomBytes(4).toString('hex')}.part`;
      try {
        await sharp(original)
          .rotate()
          .resize({ width: Number(width), withoutEnlargement: true })
          .jpeg({ quality: 80, mozjpeg: true })
          .toFile(part);
        await rename(part, path);
      } catch {
        await rm(part, { force: true });
        throw new NotFoundException('photo_missing');
      }
    }

    response.setHeader('content-type', 'image/jpeg');
    response.setHeader(
      'cache-control',
      width === undefined ? 'private, max-age=86400' : 'private, max-age=31536000, immutable',
    );
    await pipeline(createReadStream(path), response);
  }

  @Get(':id')
  async get(@CurrentUser() userId: string, @Param('id') id: string): Promise<Meal> {
    return this.meals.get(userId, id);
  }

  @Patch(':id')
  async patch(
    @CurrentUser() userId: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ): Promise<Meal> {
    const parsed = patchSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('invalid_body');
    return this.meals.update(userId, id, parsed.data);
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@CurrentUser() userId: string, @Param('id') id: string): Promise<void> {
    await this.meals.remove(userId, id);
  }

  @Post(':id/items/:itemId/swap')
  async swap(
    @CurrentUser() userId: string,
    @Param('id') id: string,
    @Param('itemId') itemId: string,
    @Body() body: unknown,
  ): Promise<Meal> {
    const parsed = swapSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('invalid_body');
    return this.meals.swapItem(userId, id, itemId, parsed.data.name);
  }

  @Post(':id/items/:itemId/confirm')
  async confirm(
    @CurrentUser() userId: string,
    @Param('id') id: string,
    @Param('itemId') itemId: string,
  ): Promise<Meal> {
    return this.meals.confirmItem(userId, id, itemId);
  }

  @Patch(':id/items/:itemId')
  async resize(
    @CurrentUser() userId: string,
    @Param('id') id: string,
    @Param('itemId') itemId: string,
    @Body() body: unknown,
  ): Promise<Meal> {
    const parsed = resizeSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('invalid_body');
    return this.meals.resize(userId, id, itemId, parsed.data.quantity, parsed.data.unit);
  }

  @Post(':id/items')
  async addItems(
    @CurrentUser() userId: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ): Promise<AddItemsResult> {
    const parsed = addItemsSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('invalid_body');
    return this.meals.addItems(userId, id, parsed.data);
  }

  @Delete(':id/items/:itemId')
  async removeItem(
    @CurrentUser() userId: string,
    @Param('id') id: string,
    @Param('itemId') itemId: string,
  ): Promise<Meal> {
    return this.meals.removeItem(userId, id, itemId);
  }

  @Post(':id/scale')
  async rescale(
    @CurrentUser() userId: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ): Promise<Meal> {
    const parsed = scaleSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('invalid_body');
    return this.meals.rescale(userId, id, parsed.data.size);
  }

  @Post(':id/cooking')
  async cooking(
    @CurrentUser() userId: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ): Promise<Meal> {
    const parsed = cookingSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('invalid_body');
    return this.meals.confirmCooking(userId, id, parsed.data.fat);
  }

  @Post(':id/eaten')
  async eaten(
    @CurrentUser() userId: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ): Promise<Meal> {
    const parsed = eatenSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('invalid_body');
    return this.meals.setEatenShare(userId, id, parsed.data.share);
  }

  @Post(':id/split')
  async split(
    @CurrentUser() userId: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ): Promise<{ left: Meal; taken: Meal }> {
    const parsed = splitSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('invalid_body');
    return this.meals.split(userId, id, parsed.data.itemIds);
  }

  @Post(':id/correct')
  async correct(
    @CurrentUser() userId: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ): Promise<CorrectionResult> {
    const parsed = correctSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('invalid_body');
    return this.meals.correct(userId, id, parsed.data.text);
  }
}
