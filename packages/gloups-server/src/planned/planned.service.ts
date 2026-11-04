import { Injectable, NotFoundException } from '@nestjs/common';
import type { Meal, MealType, PlannedMeal, PlannedMealInput } from '@mioum/contracts';
import { plannedIngredientSchema } from '@mioum/contracts';
import { z } from 'zod';
import { PrismaService } from '../prisma/prisma.service';
import { MealsService } from '../meals/meals.service';

type Row = {
  id: string;
  date: Date;
  mealType: string;
  title: string;
  totalKcal: number;
  proteinG: number;
  carbG: number;
  fatG: number;
  fiberG: number;
  minutes: number | null;
  ingredients: unknown;
  description: string | null;
  steps: unknown;
  doneMealId: string | null;
  batchId: string | null;
  note: string | null;
};

const ingredients = z.array(plannedIngredientSchema).catch([]);
const steps = z.array(z.string()).catch([]);

export function toDomain(row: Row): PlannedMeal {
  return {
    id: row.id,
    date: row.date.toISOString().slice(0, 10),
    mealType: row.mealType.toLowerCase() as MealType,
    title: row.title,
    totalKcal: row.totalKcal,
    proteinG: row.proteinG,
    carbG: row.carbG,
    fatG: row.fatG,
    fiberG: row.fiberG,
    minutes: row.minutes,
    ingredients: ingredients.parse(row.ingredients),
    description: row.description,
    steps: steps.parse(row.steps),
    doneMealId: row.doneMealId,
    batchId: row.batchId,
    note: row.note,
  };
}

/** A Postgres date column holds midnight UTC, whatever the person's clock says. */
export function dateColumn(date: string): Date {
  return new Date(`${date}T00:00:00.000Z`);
}

@Injectable()
export class PlannedService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly meals: MealsService,
  ) {}

  async list(userId: string, from: string, to: string): Promise<PlannedMeal[]> {
    const rows = await this.prisma.plannedMeal.findMany({
      where: { userId, date: { gte: dateColumn(from), lte: dateColumn(to) } },
      orderBy: [{ date: 'asc' }, { mealType: 'asc' }],
    });
    return rows.map(toDomain);
  }

  /** One meal per slot: planning a second dinner replaces the first. */
  async plan(userId: string, input: PlannedMealInput): Promise<PlannedMeal> {
    const values = {
      title: input.title,
      totalKcal: input.totalKcal,
      proteinG: input.proteinG ?? 0,
      carbG: input.carbG ?? 0,
      fatG: input.fatG ?? 0,
      fiberG: input.fiberG ?? 0,
      minutes: input.minutes,
      ingredients: input.ingredients,
      description: input.description ?? null,
      steps: input.steps ?? [],
      doneMealId: null,
      batchId: null,
      note: null,
    };

    const slot = {
      userId,
      date: dateColumn(input.date),
      mealType: input.mealType.toUpperCase() as 'BREAKFAST',
    };
    // A meal replaced takes the lines not yet bought for it off the list.
    await this.prisma.shoppingItem.deleteMany({ where: { userId, checked: false, planned: slot } });

    const row = await this.prisma.plannedMeal.upsert({
      where: { userId_date_mealType: slot },
      update: values,
      create: { ...slot, ...values },
    });
    return toDomain(row);
  }

  /** The same slot, filled from a meal already eaten: its figures are known. */
  async planFromMeal(
    userId: string,
    input: { date: string; mealType: MealType; mealId: string },
  ): Promise<PlannedMeal> {
    const meal = await this.prisma.meal.findFirst({
      where: { id: input.mealId, userId },
      select: { title: true, totalKcal: true, proteinG: true, carbG: true, fatG: true, fiberG: true },
    });
    if (meal === null) throw new NotFoundException('meal_not_found');

    return this.plan(userId, {
      date: input.date,
      mealType: input.mealType,
      title: meal.title,
      totalKcal: meal.totalKcal,
      proteinG: meal.proteinG,
      carbG: meal.carbG,
      fatG: meal.fatG,
      fiberG: meal.fiberG,
      minutes: null,
      ingredients: [],
    });
  }

  /**
   * The week back to empty: every meal not yet eaten leaves it, with the lines
   * not yet bought for it, and a batch session left without a box goes too.
   */
  async clear(userId: string, from: string, to: string): Promise<void> {
    const where = { userId, doneMealId: null, date: { gte: dateColumn(from), lte: dateColumn(to) } };
    const rows = await this.prisma.plannedMeal.findMany({ where, select: { batchId: true } });
    const batches = [...new Set(rows.flatMap((row) => (row.batchId === null ? [] : [row.batchId])))];

    await this.prisma.$transaction([
      this.prisma.shoppingItem.deleteMany({
        where: { userId, checked: false, OR: [{ planned: where }, { batchId: { in: batches } }] },
      }),
      this.prisma.plannedMeal.deleteMany({ where }),
      this.prisma.batchCook.deleteMany({ where: { userId, id: { in: batches }, planned: { none: {} } } }),
    ]);
  }

  async remove(userId: string, id: string): Promise<void> {
    const { count } = await this.prisma.plannedMeal.deleteMany({ where: { id, userId } });
    if (count === 0) throw new NotFoundException('planned_not_found');
  }

  /**
   * The plan becomes the meal. Its own figures are declared, not guessed, so
   * the day counts it the moment it is cooked, photo or no photo.
   */
  async eaten(userId: string, id: string, now = new Date()): Promise<Meal> {
    const row = await this.prisma.plannedMeal.findFirst({ where: { id, userId } });
    if (row === null) throw new NotFoundException('planned_not_found');

    const planned = toDomain(row);
    const { meal } = await this.meals.create(
      userId,
      {
        title: planned.title,
        mealType: planned.mealType,
        items: [
          {
            name: planned.title,
            quantity: 1,
            unit: 'portion',
            grams: null,
            hidden: false,
            kcal: planned.totalKcal,
            proteinG: planned.proteinG,
            carbG: planned.carbG,
            fatG: planned.fatG,
            fiberG: planned.fiberG,
            alcoholG: 0,
          },
        ],
      },
      now,
    );

    await this.prisma.plannedMeal.update({ where: { id }, data: { doneMealId: meal.id } });
    return meal;
  }
}
