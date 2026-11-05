import { Effect } from 'effect';
import { eq, inArray } from 'drizzle-orm';
import * as tables from '../db/schema';
import { requireRow } from '../db/rows';
import { insertMeal, updateMeal } from './records';
import { BadRequestException, NotFoundException } from '../http/errors';
import {
  COUNTED_CONFIDENCE,
  estimationSchema,
  mealTypeForHour,
  eatenShares,
  scaleSizes,
  totalsFromEstimation,
  type Estimation,
  type FavoriteLine,
  type Meal,
  type EatenShare,
  type MealType,
  type ScaleSize,
} from '@mioum/contracts';
import type { Database } from '../db/database';
import type { Agent, AgentRequest } from '../ai/agent.service';
import { UnparseableEstimation, estimationJsonSchema } from '../analysis/schema';
import { QuotaService, type QuotaState } from '../account/http/quota';
import { PhotoStorageService } from '../analysis/photo-storage.service';
import { alreadyLogged } from '../analysis/persist';
import { CORRECTION_SYSTEM_PROMPT, buildCorrectionMessage } from '../analysis/correction-prompt';
import { ESTIMATION_SYSTEM_PROMPT, buildEstimationMessage } from '../analysis/prompt';
import { personalContext } from '../analysis/context';
import { CIQUAL_TOOL, ground } from '../analysis/ciqual';
import { readAlternatives, toDomainMeal } from '../logging/infrastructure/meal-mapper';
import { localMoment } from '../analysis/clock';
import { placeInSlot } from './slot';

/** Enough to see a habit without dragging the whole journal in. */
const FREQUENT_LOOKBACK = 120;

type MealTypeRow = 'BREAKFAST' | 'LUNCH' | 'DINNER' | 'SNACK';

interface MacroLine {
  /** Under the counting floor the line is shown but never summed. */
  confidence: number;
  kcal: number;
  proteinG: number;
  carbG: number;
  fatG: number;
  fiberG: number;
  alcoholG: number;
}

export interface FrequentMeal {
  /** The most recent instance, the one a repeat copies. */
  id: string;
  title: string;
  totalKcal: number;
  times: number;
}

export interface CorrectionResult {
  meal: Meal;
  quota: QuotaState;
}

export interface AddItemsResult {
  meal: Meal;
  /** Where the daily allowance stands afterwards, spent or not. */
  quota: QuotaState;
}

export class MealsService {
  constructor(
    private readonly db: Database,
    private readonly agent: Agent,
    private readonly quota: QuotaService,
    private readonly photos: PhotoStorageService,
  ) {}

  /**
   * What this person eats again and again, so the commonest entry costs one
   * tap instead of a photo, a wait and a confirmation. Logging is the first
   * thing people give up on, and a repeat needs no model at all.
   */
  frequent = Effect.fn('MealsService.frequent')(
    { self: this },
    function* (this: MealsService, userId: string, limit: number = 4) {
      const recent = yield* this.db.query.meal.findMany({
        where: { userId, status: 'ANALYZED' },
        orderBy: { eatenAt: 'desc' },
        limit: FREQUENT_LOOKBACK,
        columns: { id: true, title: true, totalKcal: true, eatenAt: true },
      });

      const byTitle = new Map<string, FrequentMeal>();
      for (const meal of recent) {
        const key = meal.title.toLowerCase().replace(/[^a-z0-9]+/g, '');
        const seen = byTitle.get(key);
        // Newest first, so the first one carries the id worth repeating.
        if (seen === undefined) {
          byTitle.set(key, { id: meal.id, title: meal.title, totalKcal: meal.totalKcal, times: 1 });
        } else {
          seen.times += 1;
        }
      }

      return [...byTitle.values()]
        .filter((meal) => meal.times > 1)
        .sort((a, b) => b.times - a.times)
        .slice(0, limit);
    },
  );

  /**
   * Copies a meal onto now, lines and all. No model, no quota. The moment given
   * wins over the clock: the usual breakfast added at noon is still a breakfast.
   */
  repeat = Effect.fn('MealsService.repeat')(
    { self: this },
    function* (
      this: MealsService,
      userId: string,
      mealId: string,
      now: Date = new Date(),
      requestId?: string,
      mealType: MealType = mealTypeForHour(now.getHours()),
    ) {
      const already = yield* alreadyLogged(this.db, userId, requestId);
      if (already !== null) return already;

      const source = yield* this.db.query.meal.findFirst({
        where: { id: mealId, userId },
        with: { items: { orderBy: { position: 'asc' } } },
      });
      if (!source) return yield* Effect.fail(new NotFoundException('meal_not_found'));

      const copy = yield* this.db.transaction((tx) =>
        insertMeal(
          tx,
          {
            userId,
            requestId: requestId ?? null,
            eatenAt: now,
            mealType: mealType.toUpperCase() as MealTypeRow,
            source: source.source,
            status: 'ANALYZED',
            title: source.title,
            totalKcal: source.totalKcal,
            kcalLow: source.kcalLow,
            kcalHigh: source.kcalHigh,
            proteinG: source.proteinG,
            carbG: source.carbG,
            fatG: source.fatG,
            fiberG: source.fiberG,
            alcoholG: source.alcoholG,
          },
          source.items.map((item, position) => ({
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
            alternatives: item.alternatives ?? undefined,
            confidence: item.confidence,
            position,
          })),
        ),
      );

      return toDomainMeal(copy);
    },
  );

  get = Effect.fn('MealsService.get')(
    { self: this },
    function* (this: MealsService, userId: string, mealId: string) {
      const meal = yield* this.db.query.meal.findFirst({
        where: { id: mealId, userId },
        with: { items: true, photos: true },
      });
      if (!meal) return yield* Effect.fail(new NotFoundException('meal_not_found'));
      return toDomainMeal(meal);
    },
  );

  /** The first photo, which is the one a thumbnail wants. */
  photoKey = Effect.fn('MealsService.photoKey')(
    { self: this },
    function* (this: MealsService, userId: string, mealId: string, photoId?: string) {
      const meal = yield* this.db.query.meal.findFirst({
        where: { id: mealId, userId },
        columns: { id: true },
        with: {
          photos: {
            ...(photoId === undefined ? {} : { where: { id: photoId } }),
            orderBy: { position: 'asc' },
            limit: 1,
            columns: { key: true },
          },
        },
      });
      if (!meal) return yield* Effect.fail(new NotFoundException('meal_not_found'));
      return meal.photos.at(0)?.key ?? null;
    },
  );

  remove = Effect.fn('MealsService.remove')(
    { self: this },
    function* (this: MealsService, userId: string, mealId: string) {
      const meal = yield* this.db.query.meal.findFirst({
        where: { id: mealId, userId },
        columns: { id: true },
        with: { photos: { columns: { key: true } } },
      });
      if (!meal) return yield* Effect.fail(new NotFoundException('meal_not_found'));

      yield* Effect.map(
        this.db.delete(tables.meal).where(eq(tables.meal.id, meal.id)).returning(),
        (rows) => requireRow(rows[0]),
      );
      // The rows are gone; no picture of it must outlive them on disk.
      for (const photo of meal.photos) yield* this.photos.remove(photo.key);
    },
  );

  /** Renaming a meal or moving it between breakfast and dinner costs no tokens. */
  update = Effect.fn('MealsService.update')(
    { self: this },
    function* (
      this: MealsService,
      userId: string,
      mealId: string,
      patch: { mealType?: MealType; title?: string; eatenAt?: Date },
    ) {
      const existing = yield* this.db.query.meal.findFirst({ where: { id: mealId, userId } });
      if (!existing) return yield* Effect.fail(new NotFoundException('meal_not_found'));

      // Correcting the moment is how a meal noted late is put right, so the hour
      // follows it into that slot. An hour asked for by name always wins.
      const moved =
        patch.eatenAt === undefined &&
        patch.mealType !== undefined &&
        patch.mealType !== existing.mealType.toLowerCase()
          ? yield* placeInSlot(this.db, userId, patch.mealType, existing.eatenAt)
          : patch.eatenAt;

      const meal = yield* this.db.transaction((tx) =>
        updateMeal(tx, mealId, {
          title: patch.title,
          eatenAt: moved,
          mealType: patch.mealType
            ? (patch.mealType.toUpperCase() as 'BREAKFAST' | 'LUNCH' | 'DINNER' | 'SNACK')
            : undefined,
        }),
      );

      return toDomainMeal(meal);
    },
  );

  /**
   * Takes one of the alternatives the model offered for a food. No model call:
   * the swap carries its own values, and the line it replaces becomes the way
   * back, so the choice stays reversible.
   */
  swapItem = Effect.fn('MealsService.swapItem')(
    { self: this },
    function* (
      this: MealsService,
      userId: string,
      mealId: string,
      itemId: string,
      name: string,
      learn: boolean = true,
    ) {
      const meal = yield* this.db.query.meal.findFirst({
        where: { id: mealId, userId },
        with: { items: true, photos: true },
      });
      if (!meal) return yield* Effect.fail(new NotFoundException('meal_not_found'));

      const item = meal.items.find((candidate) => candidate.id === itemId);
      if (!item) return yield* Effect.fail(new NotFoundException('item_not_found'));

      const alternatives = readAlternatives(item.alternatives);
      const chosen = alternatives.find((candidate) => candidate.name === name);
      if (!chosen) return yield* Effect.fail(new NotFoundException('alternative_not_found'));

      const wasHere = {
        name: item.name,
        kcal: item.kcal,
        proteinG: item.proteinG,
        carbG: item.carbG,
        fatG: item.fatG,
        fiberG: item.fiberG,
        alcoholG: item.alcoholG,
      };

      const swapped = meal.items.map((candidate) =>
        candidate.id === itemId ? { ...candidate, ...chosen, confidence: 1 } : candidate,
      );

      const [, updated] = yield* this.db.transaction((tx) =>
        Effect.all([
          Effect.map(
            tx
              .update(tables.mealItem)
              .set({
                ...chosen,
                confidence: 1,
                alternatives: [...alternatives.filter((one) => one.name !== name), wasHere],
              })
              .where(eq(tables.mealItem.id, itemId))
              .returning(),
            (rows) => requireRow(rows[0]),
          ),
          updateMeal(tx, mealId, totalsFor(meal, swapped)),
        ]),
      );

      // The next photo of the same glass should not have to be told twice.
      if (learn) {
        yield* Effect.map(
          this.db
            .insert(tables.correction)
            .values({
              userId,
              mealId,
              text: `Ce qui ressemblait à « ${item.name} » était en fait « ${chosen.name} ».`,
            })
            .returning(),
          (rows) => requireRow(rows[0]),
        );
      }

      return toDomainMeal(updated);
    },
  );

  /**
   * Says a line the model could not name was right after all. Its calories
   * already counted at the estimate: this only takes the flag off.
   */
  confirmItem = Effect.fn('MealsService.confirmItem')(
    { self: this },
    function* (this: MealsService, userId: string, mealId: string, itemId: string) {
      const meal = yield* this.db.query.meal.findFirst({
        where: { id: mealId, userId },
        with: { items: true, photos: true },
      });
      if (!meal) return yield* Effect.fail(new NotFoundException('meal_not_found'));

      const item = meal.items.find((candidate) => candidate.id === itemId);
      if (!item) return yield* Effect.fail(new NotFoundException('item_not_found'));

      const settled = meal.items.map((candidate) =>
        candidate.id === itemId ? { ...candidate, confidence: 1 } : candidate,
      );

      const [, updated] = yield* this.db.transaction((tx) =>
        Effect.all([
          Effect.map(
            tx
              .update(tables.mealItem)
              .set({ confidence: 1 })
              .where(eq(tables.mealItem.id, itemId))
              .returning(),
            (rows) => requireRow(rows[0]),
          ),
          updateMeal(tx, mealId, totalsFor(meal, settled)),
        ]),
      );

      return toDomainMeal(updated);
    },
  );

  /**
   * Changes how much of a food was eaten. Everything scales with it, so this
   * is a rule of three and never a model call: asking the model to move a
   * portion from 180 g to 250 g was the commonest reason to spend an analysis.
   *
   * A different unit says the same portion in other words (30 g of chocolate
   * is 3 squares), so the values stay put; the same unit means more or less of
   * it, and everything scales.
   */
  resize = Effect.fn('MealsService.resize')(
    { self: this },
    function* (
      this: MealsService,
      userId: string,
      mealId: string,
      itemId: string,
      quantity: number,
      unit?: string,
      learn: boolean = true,
    ) {
      const meal = yield* this.db.query.meal.findFirst({
        where: { id: mealId, userId },
        with: { items: true, photos: true },
      });
      if (!meal) return yield* Effect.fail(new NotFoundException('meal_not_found'));

      const item = meal.items.find((candidate) => candidate.id === itemId);
      if (!item) return yield* Effect.fail(new NotFoundException('item_not_found'));
      if (item.quantity <= 0) return yield* Effect.fail(new NotFoundException('item_not_measurable'));

      const factor = unit !== undefined && unit !== item.unit ? 1 : quantity / item.quantity;
      const scaled = {
        quantity,
        unit: unit ?? item.unit,
        grams: item.grams === null ? null : round1(item.grams * factor),
        kcal: Math.round(item.kcal * factor),
        proteinG: round1(item.proteinG * factor),
        carbG: round1(item.carbG * factor),
        fatG: round1(item.fatG * factor),
        fiberG: round1(item.fiberG * factor),
        alcoholG: round1(item.alcoholG * factor),
      };

      const lines = meal.items.map((line) => (line.id === itemId ? { ...line, ...scaled } : line));

      const [, updated] = yield* this.db.transaction((tx) =>
        Effect.all([
          Effect.map(
            tx.update(tables.mealItem).set(scaled).where(eq(tables.mealItem.id, itemId)).returning(),
            (rows) => requireRow(rows[0]),
          ),
          updateMeal(tx, mealId, totalsFor(meal, lines)),
        ]),
      );

      // Saying the same portion in other words is not a correction; saying there
      // was more of it is, and it is the only ground truth this app ever gets
      // for free.
      if (learn && factor !== 1) {
        yield* this.notePortionFix(userId, meal.source, item, scaled.quantity, scaled.kcal);
      }

      return toDomainMeal(updated);
    },
  );

  /** What the estimate claimed against what the person said it was. */
  private notePortionFix(
    userId: string,
    source: typeof tables.meal.$inferSelect.source,
    item: { name: string; unit: string; quantity: number; kcal: number },
    realQuantity: number,
    realKcal: number,
  ) {
    return this.db
      .insert(tables.portionFix)
      .values({
        userId,
        source,
        name: item.name,
        unit: item.unit,
        saidQuantity: item.quantity,
        realQuantity,
        saidKcal: item.kcal,
        realKcal,
      })
      .pipe(Effect.asVoid);
  }

  /**
   * Logs a meal nobody estimated: picked from favourites, or typed in. The
   * values are declared rather than guessed, so the meal carries no range.
   */
  create = Effect.fn('MealsService.create')(
    { self: this },
    function* (
      this: MealsService,
      userId: string,
      input: {
        title?: string;
        eatenAt?: Date;
        mealType?: MealType;
        items: FavoriteLine[];
        requestId?: string;
      },
      now: Date = new Date(),
    ) {
      const already = yield* alreadyLogged(this.db, userId, input.requestId);
      if (already !== null) return { meal: already };

      const eatenAt = input.eatenAt ?? now;
      const totalKcal = Math.round(input.items.reduce((total, item) => total + item.kcal, 0));
      const mealType = input.mealType ?? mealTypeForHour(eatenAt.getHours());
      const totals = {
        totalKcal,
        kcalLow: totalKcal,
        kcalHigh: totalKcal,
        proteinG: round1(input.items.reduce((total, item) => total + item.proteinG, 0)),
        carbG: round1(input.items.reduce((total, item) => total + item.carbG, 0)),
        fatG: round1(input.items.reduce((total, item) => total + item.fatG, 0)),
        fiberG: round1(input.items.reduce((total, item) => total + item.fiberG, 0)),
        alcoholG: round1(input.items.reduce((total, item) => total + item.alcoholG, 0)),
      };

      const meal = yield* this.db.transaction((tx) =>
        insertMeal(
          tx,
          {
            userId,
            requestId: input.requestId ?? null,
            eatenAt,
            mealType: mealType.toUpperCase() as MealTypeRow,
            source: 'MANUAL',
            status: 'ANALYZED',
            title: input.title ?? input.items[0].name,
            ...totals,
          },
          input.items.map((item, position) => ({ ...item, confidence: 1, position })),
        ),
      );

      return { meal: toDomainMeal(meal) };
    },
  );

  /**
   * Adds what the estimation missed. Given values it is a database write and
   * costs nothing; given a sentence it spends an analysis, because a sentence
   * needs the model.
   */
  addItems = Effect.fn('MealsService.addItems')(
    { self: this },
    function* (
      this: MealsService,
      userId: string,
      mealId: string,
      input: { text: string } | { items: FavoriteLine[] },
    ) {
      const meal = yield* this.db.query.meal.findFirst({
        where: { id: mealId, userId },
        with: { items: true, photos: true },
      });
      if (!meal) return yield* Effect.fail(new NotFoundException('meal_not_found'));

      let quota = yield* this.quota.peek(userId);
      let added: FavoriteLine[];

      if ('items' in input) {
        added = input.items;
      } else {
        const reservedAt = new Date();
        quota = yield* this.quota.consume(userId, reservedAt);
        added = yield* this.estimateFoods(userId, input.text, meal.eatenAt).pipe(
          Effect.onError(() =>
            quota.limit === null
              ? Effect.void
              : this.quota.release(userId, reservedAt).pipe(Effect.orDie),
          ),
        );
      }

      // Added by hand or from a favourite: known values, nothing to vouch for.
      const lines = [...meal.items, ...added.map((item) => ({ ...item, confidence: 1 }))];
      const start = meal.items.length;

      const [, updated] = yield* this.db.transaction((tx) =>
        Effect.all([
          Effect.map(
            tx
              .insert(tables.mealItem)
              .values(
                added.map((item, index) => ({
                  ...item,
                  mealId,
                  confidence: 1,
                  position: start + index,
                })),
              )
              .returning(),
            (rows) => ({ count: rows.length }),
          ),
          updateMeal(tx, mealId, totalsFor(meal, lines)),
        ]),
      );

      return { meal: toDomainMeal(updated), quota };
    },
  );

  /** Drops a food the estimation invented. The meal keeps at least one line. */
  removeItem = Effect.fn('MealsService.removeItem')(
    { self: this },
    function* (
      this: MealsService,
      userId: string,
      mealId: string,
      itemId: string,
      learn: boolean = true,
    ) {
      const meal = yield* this.db.query.meal.findFirst({
        where: { id: mealId, userId },
        with: { items: true, photos: true },
      });
      if (!meal) return yield* Effect.fail(new NotFoundException('meal_not_found'));

      const item = meal.items.find((candidate) => candidate.id === itemId);
      if (!item) return yield* Effect.fail(new NotFoundException('item_not_found'));
      if (meal.items.length === 1) return yield* Effect.fail(new BadRequestException('last_item'));

      const lines = meal.items.filter((line) => line.id !== itemId);

      const [, updated] = yield* this.db.transaction((tx) =>
        Effect.all([
          Effect.map(
            tx.delete(tables.mealItem).where(eq(tables.mealItem.id, itemId)).returning(),
            (rows) => requireRow(rows[0]),
          ),
          updateMeal(tx, mealId, totalsFor(meal, lines)),
        ]),
      );

      if (!learn) return toDomainMeal(updated);

      // A food taken out is a food that was never on the plate: the strongest
      // correction of all, and worth learning from as much as a portion. Said in
      // words too when the model was already unsure, so the next photo of the
      // same table does not invent it again.
      yield* this.notePortionFix(userId, meal.source, item, 0, 0);
      if (item.confidence < COUNTED_CONFIDENCE) {
        yield* Effect.map(
          this.db
            .insert(tables.correction)
            .values({ userId, mealId, text: `Il n'y avait pas de « ${item.name} », ne le compte pas.` })
            .returning(),
          (rows) => requireRow(rows[0]),
        );
      }

      return toDomainMeal(updated);
    },
  );

  /**
   * Pulls lines out into a meal of their own, which is how a merge is undone:
   * the occasion guessed wrong, and what was added was really its own meal.
   */
  split = Effect.fn('MealsService.split')(
    { self: this },
    function* (this: MealsService, userId: string, mealId: string, itemIds: string[]) {
      const meal = yield* this.db.query.meal.findFirst({
        where: { id: mealId, userId },
        with: { items: { orderBy: { position: 'asc' } } },
      });
      if (!meal) return yield* Effect.fail(new NotFoundException('meal_not_found'));

      const taken = meal.items.filter((item) => itemIds.includes(item.id));
      const kept = meal.items.filter((item) => !itemIds.includes(item.id));
      if (taken.length === 0) return yield* Effect.fail(new NotFoundException('item_not_found'));
      if (kept.length === 0) return yield* Effect.fail(new BadRequestException('whole_meal'));

      const [, left, split] = yield* this.db.transaction((tx) =>
        Effect.all([
          Effect.map(
            tx
              .delete(tables.mealItem)
              .where(
                inArray(
                  tables.mealItem.id,
                  taken.map((item) => item.id),
                ),
              )
              .returning(),
            (rows) => ({ count: rows.length }),
          ),
          updateMeal(tx, mealId, totalsFor(meal, kept)),
          insertMeal(
            tx,
            {
              userId,
              eatenAt: new Date(meal.eatenAt.getTime() + 60_000),
              mealType: meal.mealType,
              source: meal.source,
              status: 'ANALYZED',
              title: taken[0].name,
              model: meal.model,
              ...totalsFor(meal, taken),
            },
            taken.map((item, position) => ({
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
              alternatives: item.alternatives ?? undefined,
              confidence: item.confidence,
              position,
            })),
          ),
        ]),
      );

      return { left: toDomainMeal(left), taken: toDomainMeal(split) };
    },
  );

  /**
   * Argues with what the photo was measured against. Everything the model
   * judged came from one reference, so saying the plate was smaller moves the
   * whole meal at once, by the square of the error: the food covers the plate,
   * its height does not follow the plate's width.
   *
   * The factor is absolute rather than compounding, so the three answers stay
   * three answers however often they are tapped; only the rounding to whole
   * calories costs anything on the way back, and it costs a calorie or two.
   */
  rescale = Effect.fn('MealsService.rescale')(
    { self: this },
    function* (this: MealsService, userId: string, mealId: string, size: ScaleSize) {
      const meal = yield* this.db.query.meal.findFirst({
        where: { id: mealId, userId },
        with: { items: true, photos: true },
      });
      if (!meal) return yield* Effect.fail(new NotFoundException('meal_not_found'));
      if (meal.scale === null) return yield* Effect.fail(new BadRequestException('nothing_measured'));

      const factor = scaleSizes[size] / meal.scaleFactor;
      if (factor === 1) return toDomainMeal(meal);

      const scaled = meal.items.map((item) => ({
        ...item,
        kcal: Math.round(item.kcal * factor),
        proteinG: round1(item.proteinG * factor),
        carbG: round1(item.carbG * factor),
        fatG: round1(item.fatG * factor),
        fiberG: round1(item.fiberG * factor),
        alcoholG: round1(item.alcoholG * factor),
      }));

      const [updated] = yield* this.db.transaction((tx) =>
        Effect.all([
          Effect.map(
            tx
              .update(tables.meal)
              .set({ ...totalsFor(meal, scaled), scaleFactor: scaleSizes[size] })
              .where(eq(tables.meal.id, mealId))
              .returning(),
            (rows) => requireRow(rows[0]),
          ),
          ...scaled.map((item) =>
            Effect.map(
              tx
                .update(tables.mealItem)
                .set({
                  kcal: item.kcal,
                  proteinG: item.proteinG,
                  carbG: item.carbG,
                  fatG: item.fatG,
                  fiberG: item.fiberG,
                  alcoholG: item.alcoholG,
                })
                .where(eq(tables.mealItem.id, item.id))
                .returning(),
              (rows) => requireRow(rows[0]),
            ),
          ),
        ]),
      );

      return toDomainMeal({ ...updated, items: scaled });
    },
  );

  /**
   * Answers the one question a photo cannot: how it was cooked. The fat the
   * estimate assumed is either confirmed, and stops being a guess, or was
   * never there, and the lines go with what was learned from them.
   */
  confirmCooking = Effect.fn('MealsService.confirmCooking')(
    { self: this },
    function* (this: MealsService, userId: string, mealId: string, fat: boolean) {
      const meal = yield* this.db.query.meal.findFirst({
        where: { id: mealId, userId },
        with: { items: true, photos: true },
      });
      if (!meal) return yield* Effect.fail(new NotFoundException('meal_not_found'));

      const assumed = meal.items.filter((item) => item.hidden);
      if (assumed.length === 0) return toDomainMeal(meal);

      if (fat) {
        const [, updated] = yield* this.db.transaction((tx) =>
          Effect.all([
            Effect.map(
              tx
                .update(tables.mealItem)
                .set({ hidden: false })
                .where(
                  inArray(
                    tables.mealItem.id,
                    assumed.map((item) => item.id),
                  ),
                )
                .returning(),
              (rows) => ({ count: rows.length }),
            ),
            Effect.map(
              tx.query.meal.findFirst({ where: { id: mealId }, with: { items: true, photos: true } }),
              requireRow,
            ),
          ]),
        );
        return toDomainMeal(updated);
      }

      const kept = meal.items.filter((item) => !item.hidden);
      if (kept.length === 0) return yield* Effect.fail(new BadRequestException('last_item'));

      const [, updated] = yield* this.db.transaction((tx) =>
        Effect.all([
          Effect.map(
            tx
              .delete(tables.mealItem)
              .where(
                inArray(
                  tables.mealItem.id,
                  assumed.map((item) => item.id),
                ),
              )
              .returning(),
            (rows) => ({ count: rows.length }),
          ),
          updateMeal(tx, mealId, totalsFor(meal, kept)),
        ]),
      );

      for (const item of assumed) yield* this.notePortionFix(userId, meal.source, item, 0, 0);

      return toDomainMeal(updated);
    },
  );

  /**
   * How much of it was eaten. Everything else assumes the plate came back
   * empty, which is where a good part of the day's error hides.
   */
  setEatenShare = Effect.fn('MealsService.setEatenShare')(
    { self: this },
    function* (this: MealsService, userId: string, mealId: string, share: EatenShare) {
      const meal = yield* this.db.query.meal.findFirst({
        where: { id: mealId, userId },
        with: { items: true, photos: true },
      });
      if (!meal) return yield* Effect.fail(new NotFoundException('meal_not_found'));

      // Absolute rather than compounding, like the scale: "half left" means half
      // of what was served, however many times it is said.
      const factor = eatenShares[share] / meal.eatenShare;
      if (factor === 1) return toDomainMeal(meal);

      const scaled = meal.items.map((item) => ({
        ...item,
        quantity: round1(item.quantity * factor),
        grams: item.grams === null ? null : round1(item.grams * factor),
        kcal: Math.round(item.kcal * factor),
        proteinG: round1(item.proteinG * factor),
        carbG: round1(item.carbG * factor),
        fatG: round1(item.fatG * factor),
        fiberG: round1(item.fiberG * factor),
        alcoholG: round1(item.alcoholG * factor),
      }));

      const [updated] = yield* this.db.transaction((tx) =>
        Effect.all([
          Effect.map(
            tx
              .update(tables.meal)
              .set({ ...totalsFor(meal, scaled), eatenShare: eatenShares[share] })
              .where(eq(tables.meal.id, mealId))
              .returning(),
            (rows) => requireRow(rows[0]),
          ),
          ...scaled.map((item) =>
            Effect.map(
              tx
                .update(tables.mealItem)
                .set({
                  quantity: item.quantity,
                  grams: item.grams,
                  kcal: item.kcal,
                  proteinG: item.proteinG,
                  carbG: item.carbG,
                  fatG: item.fatG,
                  fiberG: item.fiberG,
                  alcoholG: item.alcoholG,
                })
                .where(eq(tables.mealItem.id, item.id))
                .returning(),
              (rows) => requireRow(rows[0]),
            ),
          ),
        ]),
      );

      return toDomainMeal({ ...updated, items: scaled });
    },
  );

  correct = Effect.fn('MealsService.correct')(
    { self: this },
    function* (this: MealsService, userId: string, mealId: string, text: string) {
      const existing = yield* this.db.query.meal.findFirst({
        where: { id: mealId, userId },
        with: { items: true, photos: true },
      });
      if (!existing) return yield* Effect.fail(new NotFoundException('meal_not_found'));

      // The plate itself, so what the estimate missed can be seen rather than guessed.
      const photoKey = existing.photos.at(0)?.key;
      const image =
        photoKey === undefined
          ? undefined
          : yield* this.photos.read(photoKey).pipe(
              Effect.map((bytes) => ({
                base64: bytes.toString('base64'),
                mediaType: 'image/jpeg' as const,
              })),
              Effect.catch(() => Effect.undefined),
            );

      const reservedAt = new Date();
      const quota = yield* this.quota.consume(userId, reservedAt);

      const corrected = yield* this.askForCorrection(existing, text, userId, image).pipe(
        Effect.onError(() =>
          quota.limit === null ? Effect.void : this.quota.release(userId, reservedAt).pipe(Effect.orDie),
        ),
      );

      const totals = totalsFromEstimation(corrected);
      const meal = yield* this.db.transaction((tx) =>
        Effect.gen(function* () {
          yield* tx.insert(tables.correction).values({ userId, mealId, text });
          yield* tx.delete(tables.mealItem).where(eq(tables.mealItem.mealId, mealId));
          return yield* updateMeal(
            tx,
            mealId,
            {
              ...totals,
              title: corrected.title,
              mealType: corrected.mealType.toUpperCase() as MealTypeRow,
            },
            corrected.items.map((item, position) => ({ ...item, position })),
          );
        }),
      );

      return { meal: toDomainMeal(meal), quota };
    },
  );

  /**
   * Estimates a food on its own. The meal prompt does the job: it may well
   * answer with two lines for "un naan et un lassi", which is what was asked.
   * Its title and meal type are ignored, the lines are what matters.
   */
  private estimateFoods = Effect.fn('MealsService.estimateFoods')(
    { self: this },
    function* (this: MealsService, userId: string, text: string, eatenAt: Date) {
      const context = yield* personalContext(this.db, userId, text);

      const answer = yield* this.agent.run<unknown>({
        system: ESTIMATION_SYSTEM_PROMPT,
        text: buildEstimationMessage({
          text,
          eatenAtLabel: localMoment(eatenAt),
          recentCorrections: context.corrections,
          habits: context.habits,
          portions: context.portions,
        }),
        schema: estimationJsonSchema(),
        tools: [CIQUAL_TOOL],
        effort: 'low',
        spend: { userId, purpose: 'text' },
      });

      const estimation = estimationSchema.safeParse(answer.parsed);
      if (!estimation.success || estimation.data.notFood)
        return yield* Effect.fail(new BadRequestException('not_food'));

      return ground(estimation.data).items.map((item) => ({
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
    },
  );

  private askForCorrection = Effect.fn('MealsService.askForCorrection')(
    { self: this },
    function* (
      this: MealsService,
      existing: { eatenAt: Date; title: string; mealType: string; items: unknown[] },
      text: string,
      userId?: string,
      image?: AgentRequest['image'],
    ) {
      const previous = toEstimation(existing);

      const answer = yield* this.agent.run<unknown>({
        system: CORRECTION_SYSTEM_PROMPT,
        image,
        text: buildCorrectionMessage({
          previous,
          correction: text,
          eatenAtLabel: localMoment(existing.eatenAt),
          photo: image !== undefined,
        }),
        schema: estimationJsonSchema(),
        tools: [CIQUAL_TOOL],
        effort: 'low',
        spend: { userId, purpose: 'correction' },
      });

      let corrected = estimationSchema.safeParse(answer.parsed);
      if (!corrected.success) {
        // One more try before the person sees an error: a malformed answer is
        // rare, and the second one almost never is.
        const again = yield* this.agent.run<unknown>({
          system: CORRECTION_SYSTEM_PROMPT,
          image,
          text: buildCorrectionMessage({
            previous,
            correction: text,
            eatenAtLabel: localMoment(existing.eatenAt),
            photo: image !== undefined,
          }),
          schema: estimationJsonSchema(),
          tools: [CIQUAL_TOOL],
          effort: 'low',
          spend: { userId, purpose: 'correction' },
        });
        corrected = estimationSchema.safeParse(again.parsed);
      }
      if (!corrected.success)
        return yield* new UnparseableEstimation({ message: 'correction_unparseable' });
      return ground(corrected.data);
    },
  );
}

interface StoredItem {
  name: string;
  quantity: number;
  unit: string;
  grams: number | null;
  hidden: boolean;
  kcal: number;
  proteinG: number;
  carbG: number;
  fatG: number;
  fiberG: number;
  alcoholG: number;
  alternatives: unknown;
  confidence: number;
  position: number;
}

function toEstimation(meal: { title: string; mealType: string; items: unknown[] }): Estimation {
  const items = (meal.items as StoredItem[])
    .slice()
    .sort((a, b) => a.position - b.position)
    .map((item) => ({
      name: item.name,
      quantity: item.quantity,
      unit: item.unit,
      grams: item.grams ?? 0,
      ciqualCode: null,
      hidden: item.hidden,
      kcal: item.kcal,
      proteinG: item.proteinG,
      carbG: item.carbG,
      fatG: item.fatG,
      fiberG: item.fiberG,
      alcoholG: item.alcoholG,
      alternatives: readAlternatives(item.alternatives),
      confidence: item.confidence,
    }));

  return {
    title: meal.title,
    mealType: meal.mealType.toLowerCase() as Estimation['mealType'],
    items,
    uncertainty: 0.15,
    notFood: false,
    scale: '',
  };
}

/**
 * A meal is the sum of the lines it can name. The range keeps the width it
 * had: editing a line changes how much was eaten, not how sure the estimate
 * was.
 */
function totalsFor(
  meal: { totalKcal: number; kcalLow: number; kcalHigh: number },
  all: MacroLine[],
): {
  totalKcal: number;
  kcalLow: number;
  kcalHigh: number;
  proteinG: number;
  carbG: number;
  fatG: number;
  fiberG: number;
  alcoholG: number;
} {
  const sum = (pick: (line: MacroLine) => number) => all.reduce((total, line) => total + pick(line), 0);

  const totalKcal = Math.round(sum((line) => line.kcal));
  const ratio = meal.totalKcal === 0 ? 1 : totalKcal / meal.totalKcal;

  return {
    totalKcal,
    kcalLow: Math.round(meal.kcalLow * ratio),
    kcalHigh: Math.round(meal.kcalHigh * ratio),
    proteinG: round1(sum((line) => line.proteinG)),
    carbG: round1(sum((line) => line.carbG)),
    fatG: round1(sum((line) => line.fatG)),
    fiberG: round1(sum((line) => line.fiberG)),
    alcoholG: round1(sum((line) => line.alcoholG)),
  };
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}
