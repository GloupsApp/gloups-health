import { AiAnswerError } from '../ai/errors';
import { Effect } from 'effect';
import { and, eq, isNull, ne, sql } from 'drizzle-orm';
import * as tables from '../db/schema';
import { requireRow } from '../db/rows';
import { NotFoundException } from '../http/errors';
import { Logger } from '../logger';
import {
  batchAnswerSchema,
  batchBoxSchema,
  batchRecipeSchema,
  batchSlotSchema,
  dayKey,
  dealBoxes,
  dishesFor,
  FRIDGE_DAYS,
  inPantry,
  mealTargetKcal,
  type Batch,
  type BatchAnswer,
  type BatchMoment,
  type BatchRecipe,
  type BatchRequest,
  type MealType,
} from '@mioum/contracts';
import { z } from 'zod';
import type { Agent } from '../ai/agent.service';
import { IncrementalItemParser } from '../analysis/item-stream';
import type { DaysService } from '../days/days.service';
import type { Database } from '../db/database';
import type { QuotaService, QuotaState } from '../quota/quota.service';
import { dateColumn } from '../planning/infrastructure/drizzle-planned-meals';
import { lockPlannedMeals } from '../planning/infrastructure/plan-lock';
import { readKitchen } from '../profile/kitchen';
import { inspiration, recentTitles } from '../ai/variety';
import { buildBatchMessage, BATCH_SYSTEM_PROMPT, type BatchMomentTarget } from './batch.prompt';

const MOMENTS: BatchMoment[] = ['lunch', 'dinner', 'snack'];
/** Half an hour a dish, as they cook side by side, plus the setting up and the boxing. */
const MINUTES_PER_DISH = 30;
/** Cooked in the box on the day, a dish only needs cutting and filling. */
const MINUTES_PER_DISH_IN_BOX = 15;
const MINUTES_AROUND = 30;
const MAX_MINUTES = 180;
const DAY_MS = 86_400_000;
/** A proposal older than this is not waiting for anyone any more. */
const DRAFT_MS = 2 * 60 * 60 * 1000;

let cachedSchema: Record<string, unknown> | null = null;

function answerJsonSchema(): Record<string, unknown> {
  if (cachedSchema === null) {
    const { $schema, ...rest } = z.toJSONSchema(batchAnswerSchema, { io: 'input' }) as Record<
      string,
      unknown
    >;
    void $schema;
    cachedSchema = rest;
  }
  return cachedSchema;
}

const boxesSchema = z.array(batchBoxSchema);

function toBatch(row: {
  id: string;
  cookDate: Date;
  minutes: number;
  people: number;
  plan: unknown;
  boxes: unknown;
  confirmed: boolean;
  inBox: boolean;
}): Batch {
  return {
    ...batchAnswerSchema.parse(row.plan),
    id: row.id,
    cookDate: row.cookDate.toISOString().slice(0, 10),
    minutes: row.minutes,
    people: row.people,
    boxes: boxesSchema.parse(row.boxes),
    confirmed: row.confirmed,
    inBox: row.inBox,
  };
}

/** The dishes a line goes into, as the list shows them under its name. */
function usedFor(batch: Batch, recipes: number[]): string | null {
  const titles = [...new Set(recipes)]
    .map((index) => batch.recipes[index]?.title)
    .filter((title): title is string => title !== undefined)
    // "Chili sin carne, riz" reads as "Chili sin carne" once it is a tag.
    .map((title) => title.split(',')[0].trim());
  return titles.length === 0 ? null : titles.join(', ');
}

/** What a box says on its lid: where it waits and how it comes back. */
function boxNote(recipe: BatchRecipe, storage: 'fridge' | 'freezer'): string {
  const where = storage === 'freezer' ? 'Au congélateur, à passer au frigo la veille au soir.' : 'Au frigo.';
  const finish = recipe.finish === null ? '' : ` Au moment de manger: ${recipe.finish.replace(/\.$/, '')}.`;
  return `${where} ${recipe.reheat.replace(/\.$/, '')}.${finish}`;
}

/**
 * The plan with one dish written anew: its steps take the old dish's place in
 * the thread, and its shopping joins the list. A line the old dish shared with
 * another keeps its quantity, which may leave a little extra in the basket.
 */
function replaceDish(plan: BatchAnswer, index: number, dish: BatchAnswer): BatchAnswer {
  const old = plan.recipes[index];
  const recipes = plan.recipes.map((recipe, at) =>
    at === index ? { ...dish.recipes[0], mealType: old.mealType, portions: old.portions } : recipe,
  );

  const kept = plan.steps.filter((step) => step.recipe !== index);
  const first = plan.steps.findIndex((step) => step.recipe === index);
  // No step of its own before: the new ones go ahead of the boxing, which comes last.
  const at = first === -1 ? Math.max(0, kept.length - 1) : first;
  const own = dish.steps.map((step) => ({ ...step, recipe: index }));
  const steps = [...kept.slice(0, at), ...own, ...kept.slice(at)];

  const shopping = plan.shopping
    .filter((line) => line.recipes.length === 0 || line.recipes.some((one) => one !== index))
    .map((line) => ({ ...line, recipes: line.recipes.filter((one) => one !== index) }));
  for (const line of dish.shopping) {
    const same = shopping.find((one) => one.name.toLowerCase() === line.name.toLowerCase());
    if (same === undefined) {
      shopping.push({ ...line, recipes: [index] });
      continue;
    }
    same.recipes.push(index);
    same.quantity = [same.quantity, line.quantity].filter((part) => part !== null).join(' + ') || null;
  }

  return { recipes, steps, shopping };
}

type BatchEvent =
  | { type: 'started' }
  | { type: 'recipe'; recipe: BatchRecipe }
  | { type: 'done'; batch: Batch; quota: QuotaState };

export class BatchService {
  private readonly logger = new Logger(BatchService.name);

  constructor(
    private readonly agent: Agent,
    private readonly days: DaysService,
    private readonly db: Database,
    private readonly quota: QuotaService,
  ) {}

  /**
   * A session's dishes, yielded one by one as the model writes them, then the
   * whole plan with its boxes dealt out. Nothing is planned yet: the person
   * sees the week first and says yes. Given a dish to swap, only that dish is
   * written, and it is folded into the plan already there.
   */
  compose(
    userId: string,
    request: BatchRequest,
    emit: (event: BatchEvent) => Effect.Effect<void>,
    at?: Date,
    swap?: { id: string; index: number; plan: BatchAnswer },
  ) {
    return Effect.gen({ self: this }, function* () {
      const now = at ?? new Date();
      const [kitchen, profile] = yield* Effect.all(
        [
          readKitchen(this.db, userId),
          this.db.query.profile.findFirst({
            where: { userId },
            columns: { timeZone: true, skippedMoments: true },
          }),
        ],
        { concurrency: 'unbounded' },
      );
      const skipped = (profile?.skippedMoments ?? []).map((one) => one.toLowerCase() as MealType);
      const today = dayKey(now, profile?.timeZone ?? 'Europe/Paris');
      const summary = yield* this.days.getDay(userId, today, now);
      const quota = yield* this.quota.consumeCoach(userId, now);
      // The question is paid for: the caller can open the stream now, long
      // before the model has anything to say.
      yield* emit({ type: 'started' });

      const cooked = Date.parse(`${request.cookDate}T00:00:00Z`);
      const moments: BatchMomentTarget[] = MOMENTS.map((mealType) => {
        const slots = request.slots.filter((slot) => slot.mealType === mealType);
        // A box is the size of the same meal cooked on the day: its part of an ordinary day.
        const base = summary.baseBudgetKcal;
        const kcal = mealTargetKcal({
          mealType,
          budgetKcal: base,
          remainingKcal: base,
          settled: [],
          skipped,
        });
        const part = kcal / base;
        return {
          mealType,
          boxes: slots.length,
          fridgeBoxes: slots.filter(
            (slot) => (Date.parse(`${slot.date}T00:00:00Z`) - cooked) / DAY_MS <= FRIDGE_DAYS,
          ).length,
          dishes: dishesFor(mealType, slots.length),
          kcalPerBox: kcal,
          proteinPerBox: Math.round(summary.protein.targetG * part),
          carbPerBox: Math.round(summary.carb.targetG * part),
          fatPerBox: Math.round(summary.fat.targetG * part),
          fiberPerBox: Math.round(summary.fiber.targetG * part),
        };
      }).filter((moment) => moment.boxes > 0);
      const minutes = Math.min(
        MAX_MINUTES,
        MINUTES_AROUND +
          moments.reduce((total, moment) => total + moment.dishes, 0) *
            (request.inBox ? MINUTES_PER_DISH_IN_BOX : MINUTES_PER_DISH),
      );

      const recent = yield* recentTitles(this.db, userId, now);

      const message = buildBatchMessage({
        cookDate: request.cookDate,
        moments,
        minutes,
        people: request.people,
        inBox: request.inBox,
        kitchen,
        recentTitles: recent,
        inspiration: kitchen.novelty ? inspiration() : null,
      });
      const old = swap?.plan.recipes[swap.index];
      const parser = new IncrementalItemParser('recipes');
      const generated = yield* this.agent.stream<unknown>(
        {
          system: BATCH_SYSTEM_PROMPT,
          // Most of the wait is the writing, not the thinking: low keeps the
          // minute of silence short, and the prompt keeps the answer lean.
          effort: 'low',
          text:
            swap === undefined || old === undefined
              ? message
              : `${message}\n\nPlats déjà retenus, que tu gardes tels quels:\n${swap.plan.recipes
                  .map(
                    (recipe, index) =>
                      `${index}. ${recipe.title} (${recipe.mealType ?? 'lunch ou dinner'}), ${recipe.portions} portions`,
                  )
                  .join(
                    '\n',
                  )}\nÉcris un seul plat, qui remplace le plat ${swap.index} sans lui ressembler: mealType ${old.mealType ?? 'lunch'}, ${old.portions} portions, et il cuit à côté des autres avec les appareils qui restent libres. recipes ne contient que lui; steps ne donne que ses étapes, sans la mise en boîtes, qui existe déjà; shopping ne liste que ses ingrédients.`,
          schema: answerJsonSchema(),
          spend: { userId, purpose: swap === undefined ? 'batch' : 'batch-swap' },
        },
        (delta) =>
          Effect.gen(function* () {
            for (const found of parser.push(delta)) {
              const recipe = batchRecipeSchema.safeParse(found);
              if (recipe.success) yield* emit({ type: 'recipe', recipe: recipe.data });
            }
          }),
      );

      const parsed = batchAnswerSchema.safeParse(generated.parsed);
      if (!parsed.success || parsed.data.recipes.length === 0) {
        yield* this.logger.error('Model returned no parseable batch');
        if (quota.limit !== null) yield* this.quota.releaseCoach(userId, now);
        return yield* new AiAnswerError({ workflow: 'batch' });
      }

      const written: BatchAnswer = {
        ...parsed.data,
        // A step pointing past the dishes would name one that does not exist.
        steps: parsed.data.steps.filter(
          (one) => one.recipe === null || one.recipe < parsed.data.recipes.length,
        ),
      };
      const answer = swap === undefined ? written : replaceDish(swap.plan, swap.index, written);
      const boxes = dealBoxes(answer.recipes, request.slots, request.cookDate);
      // A new proposal replaces the one before it: left behind, an old one came
      // back on the next visit instead of the choices.
      const { batchCook } = tables;
      const row = yield* this.db.transaction((tx) =>
        Effect.gen(function* () {
          yield* lockPlannedMeals(tx, userId);
          if (swap !== undefined) {
            const [updated] = yield* tx
              .update(batchCook)
              .set({ plan: answer, boxes })
              .where(
                and(eq(batchCook.id, swap.id), eq(batchCook.userId, userId), eq(batchCook.confirmed, false)),
              )
              .returning();
            if (!updated) return yield* Effect.fail(new NotFoundException('batch_not_found'));
            return updated;
          }

          yield* tx
            .delete(batchCook)
            .where(and(eq(batchCook.userId, userId), eq(batchCook.confirmed, false)));
          const [draft] = yield* tx
            .insert(batchCook)
            .values({
              userId,
              cookDate: dateColumn(request.cookDate),
              minutes,
              people: request.people,
              inBox: request.inBox,
              slots: request.slots,
              plan: answer,
              boxes,
            })
            .returning();
          return requireRow(draft);
        }),
      );

      yield* emit({ type: 'done', batch: toBatch(row), quota });
    });
  }

  /** One dish of a proposal not yet said yes to, replaced by another. */
  swap(
    userId: string,
    id: string,
    index: number,
    emit: (event: BatchEvent) => Effect.Effect<void>,
    at?: Date,
  ) {
    return Effect.gen({ self: this }, function* () {
      const row = yield* this.db.query.batchCook.findFirst({ where: { id, userId, confirmed: false } });
      if (!row) return yield* Effect.fail(new NotFoundException('batch_not_found'));
      const batch = toBatch(row);
      if (index >= batch.recipes.length) return yield* Effect.fail(new NotFoundException('recipe_not_found'));

      const slots = z.array(batchSlotSchema).catch([]).parse(row.slots);
      return yield* this.compose(
        userId,
        {
          cookDate: batch.cookDate,
          // A session from before slots were kept deals over the boxes it had.
          slots: slots.length > 0 ? slots : batch.boxes.map(({ date, mealType }) => ({ date, mealType })),
          people: batch.people,
          inBox: batch.inBox,
        },
        emit,
        at,
        { id, index, plan: { recipes: batch.recipes, steps: batch.steps, shopping: batch.shopping } },
      );
    });
  }

  /**
   * The proposal composed in the last two hours and not yet said yes to: a
   * stream cut on the way still leaves its answer here, already paid for.
   */
  draft(userId: string, at?: Date) {
    return Effect.gen({ self: this }, function* () {
      const now = at ?? new Date();
      const row = yield* this.db.query.batchCook.findFirst({
        where: { userId, confirmed: false, createdAt: { gte: new Date(now.getTime() - DRAFT_MS) } },
        orderBy: { createdAt: 'desc' },
      });
      return row === undefined ? null : toBatch(row);
    });
  }

  /**
   * Says yes to a session: every box takes its slot in the week, replacing
   * whatever was planned there, and what the dishes need goes on the list.
   */
  confirm(userId: string, id: string) {
    return Effect.gen({ self: this }, function* () {
      const kitchen = yield* readKitchen(this.db, userId);
      const { batchCook, plannedMeal, shoppingItem } = tables;

      return yield* this.db.transaction((tx) =>
        Effect.gen(function* () {
          yield* lockPlannedMeals(tx, userId);
          const [row] = yield* tx
            .select()
            .from(batchCook)
            .where(and(eq(batchCook.id, id), eq(batchCook.userId, userId)))
            .for('update');
          if (!row) return yield* Effect.fail(new NotFoundException('batch_not_found'));
          const batch = toBatch(row);
          if (batch.confirmed) return batch;

          const waiting = yield* tx.query.shoppingItem.findMany({
            where: { userId, checked: false },
            columns: { name: true },
          });
          const known = new Set(waiting.map((item) => item.name.toLowerCase()));
          const shopping = batch.shopping.filter((line) => !inPantry(line.name, kitchen.pantry));

          for (const box of batch.boxes) {
            const recipe = batch.recipes[box.recipe];
            const slot = {
              userId,
              date: dateColumn(box.date),
              mealType: box.mealType.toUpperCase() as Uppercase<BatchMoment>,
            };
            const values = {
              title: recipe.title,
              totalKcal: recipe.totalKcal,
              proteinG: recipe.proteinG,
              carbG: recipe.carbG,
              fatG: recipe.fatG,
              fiberG: recipe.fiberG,
              minutes: null,
              // Bought once for the session, not once per box.
              ingredients: [],
              doneMealId: null,
              batchId: batch.id,
              note: boxNote(recipe, box.storage),
            };
            yield* tx
              .insert(plannedMeal)
              .values({ ...slot, ...values })
              .onConflictDoUpdate({
                target: [plannedMeal.userId, plannedMeal.date, plannedMeal.mealType],
                set: values,
              });
          }

          const fresh = shopping
            .filter((line) => !known.has(line.name.toLowerCase()))
            .map((line) => ({
              userId,
              name: line.name,
              quantity: line.quantity,
              alternative: line.alternative,
              batchId: batch.id,
              usedFor: usedFor(batch, line.recipes),
            }));
          if (fresh.length > 0) yield* tx.insert(shoppingItem).values(fresh);

          // A line already waiting on the list joins the session rather than being bought twice.
          for (const line of shopping.filter((line) => known.has(line.name.toLowerCase()))) {
            yield* tx
              .update(shoppingItem)
              .set({ batchId: batch.id, usedFor: usedFor(batch, line.recipes) })
              .where(
                and(
                  eq(shoppingItem.userId, userId),
                  eq(shoppingItem.checked, false),
                  sql`lower(${shoppingItem.name}) = lower(${line.name})`,
                ),
              );
          }

          yield* tx.update(batchCook).set({ confirmed: true }).where(eq(batchCook.id, id));
          // The other proposals of the day are answered by this one.
          yield* tx
            .delete(batchCook)
            .where(and(eq(batchCook.userId, userId), eq(batchCook.confirmed, false), ne(batchCook.id, id)));
          return { ...batch, confirmed: true };
        }),
      );
    });
  }

  /** The session being cooked or eaten through: the latest one said yes to, for a week. */
  current(userId: string, at?: Date) {
    return Effect.gen({ self: this }, function* () {
      const now = at ?? new Date();
      const row = yield* this.db.query.batchCook.findFirst({
        where: { userId, confirmed: true, cookDate: { gte: new Date(now.getTime() - 7 * DAY_MS) } },
        orderBy: { createdAt: 'desc' },
      });
      return row === undefined ? null : toBatch(row);
    });
  }

  /** Called off: the boxes not yet eaten leave the week, the shopping stays. */
  remove(userId: string, id: string) {
    const { batchCook, plannedMeal } = tables;
    const owned = and(eq(batchCook.id, id), eq(batchCook.userId, userId));
    return this.db.transaction((tx) =>
      Effect.gen(function* () {
        yield* lockPlannedMeals(tx, userId);
        const [row] = yield* tx.select({ id: batchCook.id }).from(batchCook).where(owned).for('update');
        if (!row) return yield* Effect.fail(new NotFoundException('batch_not_found'));
        yield* tx
          .delete(plannedMeal)
          .where(
            and(eq(plannedMeal.userId, userId), eq(plannedMeal.batchId, id), isNull(plannedMeal.doneMealId)),
          );
        yield* tx.delete(batchCook).where(owned);
      }),
    );
  }
}
