import { Injectable, NotFoundException } from '@nestjs/common';
import {
  favoriteLineSchema,
  type Favorite,
  type FavoriteLine,
  type FoodSuggestion,
} from '@mioum/contracts';
import type { Favorite as FavoriteRow } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

/** Enough recent lines to cover what someone eats in a fortnight. */
const RECENT_ITEMS = 300;
const SUGGESTIONS = 24;

@Injectable()
export class FavoritesService {
  constructor(private readonly prisma: PrismaService) {}

  async list(userId: string): Promise<Favorite[]> {
    const rows = await this.prisma.favorite.findMany({
      where: { userId },
      orderBy: [{ uses: 'desc' }, { createdAt: 'desc' }],
    });
    return rows.map(toDomainFavorite);
  }

  /**
   * Pins a whole meal, or one of its foods. What is stored is a copy: the
   * meal can be edited or deleted afterwards without touching the favourite.
   */
  async pin(userId: string, input: { mealId: string; itemId?: string }): Promise<Favorite> {
    const meal = await this.prisma.meal.findFirst({
      where: { id: input.mealId, userId },
      include: { items: { orderBy: { position: 'asc' } } },
    });
    if (!meal) throw new NotFoundException('meal_not_found');

    const lines =
      input.itemId === undefined
        ? meal.items
        : meal.items.filter((item) => item.id === input.itemId);
    if (lines.length === 0) throw new NotFoundException('item_not_found');

    const items: FavoriteLine[] = lines.map((item) => ({
      name: item.name,
      quantity: item.quantity,
      unit: item.unit,
      grams: item.grams,
      hidden: item.hidden,
      kcal: item.kcal,
      proteinG: item.proteinG,
      carbG: item.carbG,
      fatG: item.fatG,
      fiberG: item.fiberG,
      alcoholG: item.alcoholG,
    }));

    const row = await this.prisma.favorite.create({
      data: {
        userId,
        kind: input.itemId === undefined ? 'MEAL' : 'FOOD',
        title: input.itemId === undefined ? meal.title : items[0].name,
        items,
        totalKcal: Math.round(items.reduce((total, item) => total + item.kcal, 0)),
        sourceMealId: meal.id,
        sourceItemId: input.itemId ?? null,
      },
    });

    return toDomainFavorite(row);
  }

  /** A new name, or new lines: the snapshot is the person's to edit. */
  async retouch(
    userId: string,
    id: string,
    patch: { title?: string; items?: FavoriteLine[] },
  ): Promise<Favorite> {
    const existing = await this.prisma.favorite.findFirst({ where: { id, userId } });
    if (!existing) throw new NotFoundException('favorite_not_found');

    const items = patch.items ?? readLines(existing.items);
    const row = await this.prisma.favorite.update({
      where: { id },
      data: {
        title: patch.title ?? existing.title,
        items,
        totalKcal: Math.round(items.reduce((total, item) => total + item.kcal, 0)),
      },
    });
    return toDomainFavorite(row);
  }

  async unpin(userId: string, id: string): Promise<void> {
    const deleted = await this.prisma.favorite.deleteMany({ where: { id, userId } });
    if (deleted.count === 0) throw new NotFoundException('favorite_not_found');
  }

  /** Counts one use, so what someone reaches for most rises to the top. */
  async used(userId: string, id: string): Promise<void> {
    const updated = await this.prisma.favorite.updateMany({
      where: { id, userId },
      data: { uses: { increment: 1 } },
    });
    if (updated.count === 0) throw new NotFoundException('favorite_not_found');
  }

  /**
   * What can be added to a meal without the model: the pinned foods first,
   * then what this person has eaten lately, one line per food.
   */
  async foods(userId: string, query?: string): Promise<FoodSuggestion[]> {
    const [pinned, recent] = await Promise.all([
      this.prisma.favorite.findMany({
        where: { userId, kind: 'FOOD' },
        orderBy: [{ uses: 'desc' }, { createdAt: 'desc' }],
      }),
      this.prisma.mealItem.findMany({
        where: {
          meal: { userId },
          ...(query === undefined ? {} : { name: { contains: query, mode: 'insensitive' } }),
        },
        orderBy: { meal: { eatenAt: 'desc' } },
        take: RECENT_ITEMS,
      }),
    ]);

    const needle = query?.toLowerCase() ?? '';
    const found = new Map<string, FoodSuggestion>();

    for (const favorite of pinned) {
      const line = readLines(favorite.items)[0];
      if (line === undefined) continue;
      if (!line.name.toLowerCase().includes(needle)) continue;
      found.set(line.name.toLowerCase(), { ...line, favoriteId: favorite.id });
    }

    for (const item of recent) {
      const key = item.name.toLowerCase();
      if (found.has(key)) continue;
      found.set(key, {
        name: item.name,
        quantity: item.quantity,
        unit: item.unit,
        grams: item.grams,
        hidden: item.hidden,
        kcal: item.kcal,
        proteinG: item.proteinG,
        carbG: item.carbG,
        fatG: item.fatG,
        fiberG: item.fiberG,
        alcoholG: item.alcoholG,
        favoriteId: null,
      });
      if (found.size >= SUGGESTIONS) break;
    }

    return [...found.values()].slice(0, SUGGESTIONS);
  }
}

function toDomainFavorite(row: FavoriteRow): Favorite {
  return {
    id: row.id,
    kind: row.kind === 'MEAL' ? 'meal' : 'food',
    title: row.title,
    totalKcal: row.totalKcal,
    items: readLines(row.items),
    sourceMealId: row.sourceMealId,
    sourceItemId: row.sourceItemId,
  };
}

/** Written by an older shape of the snapshot: treat as nothing to reuse. */
function readLines(value: unknown): FavoriteLine[] {
  const parsed = favoriteLineSchema.array().safeParse(value);
  if (!parsed.success) return [];
  return parsed.data;
}
