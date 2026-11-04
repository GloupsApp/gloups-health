import { Injectable, NotFoundException } from '@nestjs/common';
import { inPantry, type ShoppingInput, type ShoppingItem } from '@mioum/contracts';
import { readKitchen } from '../profile/kitchen';
import { PrismaService } from '../prisma/prisma.service';

type Row = {
  id: string;
  name: string;
  quantity: string | null;
  checked: boolean;
  plannedMealId: string | null;
  batchId: string | null;
  usedFor: string | null;
  alternative: string | null;
  planned: { date: Date; title: string } | null;
};

function toDomain(row: Row): ShoppingItem {
  return {
    id: row.id,
    name: row.name,
    quantity: row.quantity,
    checked: row.checked,
    plannedMealId: row.plannedMealId,
    plannedDate: row.planned === null ? null : row.planned.date.toISOString().slice(0, 10),
    usedFor: row.usedFor ?? row.planned?.title ?? null,
    batchId: row.batchId,
    alternative: row.alternative,
  };
}

@Injectable()
export class ShoppingService {
  constructor(private readonly prisma: PrismaService) {}

  async list(userId: string): Promise<ShoppingItem[]> {
    const rows = await this.prisma.shoppingItem.findMany({
      where: { userId },
      include: { planned: { select: { date: true, title: true } } },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map(toDomain);
  }

  async add(userId: string, input: ShoppingInput): Promise<ShoppingItem> {
    const row = await this.prisma.shoppingItem.create({
      data: { userId, name: input.name, quantity: input.quantity },
      include: { planned: { select: { date: true, title: true } } },
    });
    return toDomain(row);
  }

  /**
   * What a planned meal needs, minus what is already waiting on the list:
   * planning the same dinner twice must not buy the cabillaud twice.
   */
  async addFromPlanned(userId: string, plannedMealId: string): Promise<ShoppingItem[]> {
    const planned = await this.prisma.plannedMeal.findFirst({
      where: { id: plannedMealId, userId },
      select: { id: true, ingredients: true },
    });
    if (planned === null) throw new NotFoundException('planned_not_found');

    const ingredients = Array.isArray(planned.ingredients)
      ? (planned.ingredients as { name?: unknown; quantity?: unknown; alternative?: unknown }[])
      : [];
    const [waiting, kitchen] = await Promise.all([
      this.prisma.shoppingItem.findMany({ where: { userId, checked: false }, select: { name: true } }),
      readKitchen(this.prisma, userId),
    ]);
    const known = new Set(waiting.map((item) => item.name.toLowerCase()));

    const fresh = ingredients
      .filter((line) => typeof line.name === 'string' && line.name.length > 0)
      .filter((line) => !known.has(String(line.name).toLowerCase()))
      .filter((line) => !inPantry(String(line.name), kitchen.pantry))
      .map((line) => ({
        userId,
        plannedMealId: planned.id,
        name: String(line.name),
        quantity: typeof line.quantity === 'string' ? line.quantity : null,
        alternative: typeof line.alternative === 'string' ? line.alternative : null,
      }));

    if (fresh.length > 0) await this.prisma.shoppingItem.createMany({ data: fresh });
    return this.list(userId);
  }

  async check(userId: string, id: string, checked: boolean): Promise<ShoppingItem> {
    const { count } = await this.prisma.shoppingItem.updateMany({
      where: { id, userId },
      data: { checked },
    });
    if (count === 0) throw new NotFoundException('item_not_found');

    const row = await this.prisma.shoppingItem.findUniqueOrThrow({
      where: { id },
      include: { planned: { select: { date: true, title: true } } },
    });
    return toDomain(row);
  }

  async remove(userId: string, id: string): Promise<void> {
    const { count } = await this.prisma.shoppingItem.deleteMany({ where: { id, userId } });
    if (count === 0) throw new NotFoundException('item_not_found');
  }

  /** Emptying the list is the person's gesture, never a timer's. */
  async clear(userId: string, onlyChecked: boolean): Promise<void> {
    await this.prisma.shoppingItem.deleteMany({
      where: { userId, ...(onlyChecked ? { checked: true } : {}) },
    });
  }
}
