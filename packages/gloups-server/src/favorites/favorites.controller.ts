import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { z } from 'zod';
import { favoriteLineSchema, type Favorite, type FoodSuggestion } from '@mioum/contracts';
import { CurrentUser } from '../auth/current-user.decorator';
import { FavoritesService } from './favorites.service';

const retouchSchema = z
  .object({
    title: z.string().min(1).max(80).optional(),
    items: z.array(favoriteLineSchema).min(1).max(20).optional(),
  })
  .refine((patch) => patch.title !== undefined || patch.items !== undefined, { message: 'empty_patch' });

const pinSchema = z.object({
  mealId: z.string().min(1),
  /** Given to pin one food of that meal rather than the whole meal. */
  itemId: z.string().min(1).optional(),
});

@Controller('favorites')
export class FavoritesController {
  constructor(private readonly favorites: FavoritesService) {}

  @Get()
  async list(@CurrentUser() userId: string): Promise<Favorite[]> {
    return this.favorites.list(userId);
  }

  @Post()
  async pin(@CurrentUser() userId: string, @Body() body: unknown): Promise<Favorite> {
    const parsed = pinSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('invalid_body');
    return this.favorites.pin(userId, parsed.data);
  }

  @Patch(':id')
  async retouch(
    @CurrentUser() userId: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ): Promise<Favorite> {
    const parsed = retouchSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('invalid_body');
    return this.favorites.retouch(userId, id, parsed.data);
  }

  @Post(':id/used')
  @HttpCode(204)
  async used(@CurrentUser() userId: string, @Param('id') id: string): Promise<void> {
    await this.favorites.used(userId, id);
  }

  @Delete(':id')
  @HttpCode(204)
  async unpin(@CurrentUser() userId: string, @Param('id') id: string): Promise<void> {
    await this.favorites.unpin(userId, id);
  }
}

/** What a meal can be built from with no model involved. */
@Controller('foods')
export class FoodsController {
  constructor(private readonly favorites: FavoritesService) {}

  @Get()
  async search(
    @CurrentUser() userId: string,
    @Query('q') query?: string,
  ): Promise<FoodSuggestion[]> {
    const needle = query?.trim() ?? '';
    return this.favorites.foods(userId, needle.length < 2 ? undefined : needle);
  }
}
