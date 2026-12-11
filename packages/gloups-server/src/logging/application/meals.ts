import {
  COUNTED_CONFIDENCE,
  eatenShares,
  scaleSizes,
  type EatenShare,
  type FavoriteLine,
  type Meal,
  type MealType,
  type ScaleSize,
} from '@gloups/contracts';
import { Array as Arr, Context, DateTime, Effect, Layer, Option } from 'effect';
import type { QuotaState } from '../../shared/domain/quota';
import type { Language } from '../../shared/domain/language';
import type { UserId } from '../../shared/domain/user-id';
import {
  AlternativeNotFound,
  ItemNotFound,
  ItemNotMeasurable,
  LastItem,
  MealNotFound,
  NotFood,
  NothingMeasured,
  WholeMeal,
  type MealUpstream,
} from '../domain/errors';
import {
  declaredTotals,
  frequentMeals,
  mealTypeAt,
  readAlternatives,
  removalCorrection,
  rescaledLine,
  resizedLine,
  servedLine,
  swapCorrection,
  swappedAlternatives,
  toDomainMeal,
  totalsFor,
  type FrequentMeal,
  type StoredLine,
} from '../domain/meal';
import { MealAllowance, MealEstimator, MealPhotos } from './meal-neighbours';
import { MealRecords, type NewLine } from './meal-records';
import { dateAt } from '../../shared/domain/wall-clock';

type Line = MealNotFound | ItemNotFound;

export interface MealEntry {
  readonly title?: string;
  readonly eatenAt?: Date;
  readonly mealType?: MealType;
  readonly items: FavoriteLine[];
  readonly requestId?: string;
}

/** A line copied elsewhere keeps everything but where it sat. */
function copyLine(item: StoredLine, position: number): NewLine {
  return {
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
  };
}

function inOrder(items: readonly StoredLine[]): StoredLine[] {
  return items.slice().sort((a, b) => a.position - b.position);
}

export class Meals extends Context.Service<
  Meals,
  {
    /**
     * What this person eats again and again, so the commonest entry costs one
     * tap instead of a photo, a wait and a confirmation. Logging is the first
     * thing people give up on, and a repeat needs no model at all.
     */
    frequent(userId: UserId, mealType?: MealType, limit?: number): Effect.Effect<FrequentMeal[]>;
    /**
     * Copies a meal onto now, lines and all. No model, no quota. The moment given
     * wins over the clock: the usual breakfast added at noon is still a breakfast.
     */
    repeat(
      userId: UserId,
      mealId: string,
      now: Date,
      requestId?: string,
      mealType?: MealType,
    ): Effect.Effect<Meal, MealNotFound>;
    get(userId: UserId, mealId: string): Effect.Effect<Meal, MealNotFound>;
    /** The first photo, which is the one a thumbnail wants. */
    photoKey(userId: UserId, mealId: string, photoId?: string): Effect.Effect<string | null, MealNotFound>;
    remove(userId: UserId, mealId: string): Effect.Effect<void, MealNotFound>;
    /** Renaming a meal or moving it between breakfast and dinner costs no tokens. */
    update(
      userId: UserId,
      mealId: string,
      patch: { mealType?: MealType; title?: string; eatenAt?: Date },
    ): Effect.Effect<Meal, MealNotFound>;
    /**
     * Takes one of the alternatives the model offered for a food. No model call:
     * the swap carries its own values, and the line it replaces becomes the way
     * back, so the choice stays reversible.
     */
    swapItem(
      userId: UserId,
      mealId: string,
      itemId: string,
      name: string,
      learn?: boolean,
    ): Effect.Effect<Meal, Line | AlternativeNotFound>;
    /**
     * Says a line the model could not name was right after all. Its calories
     * already counted at the estimate: this only takes the flag off.
     */
    confirmItem(userId: UserId, mealId: string, itemId: string): Effect.Effect<Meal, Line>;
    /**
     * Changes how much of a food was eaten. Everything scales with it, so this
     * is a rule of three and never a model call: asking the model to move a
     * portion from 180 g to 250 g was the commonest reason to spend an analysis.
     */
    resize(
      userId: UserId,
      mealId: string,
      itemId: string,
      quantity: number,
      unit?: string,
      learn?: boolean,
    ): Effect.Effect<Meal, Line | ItemNotMeasurable>;
    /**
     * Logs a meal nobody estimated: picked from favourites, or typed in. The
     * values are declared rather than guessed, so the meal carries no range.
     */
    create(userId: UserId, input: MealEntry, now: Date): Effect.Effect<{ meal: Meal }>;
    /**
     * Adds what the estimation missed. Given values it is a database write and
     * costs nothing; given a sentence it spends an analysis, because a sentence
     * needs the model.
     */
    addItems(
      userId: UserId,
      mealId: string,
      input: { text: string } | { items: FavoriteLine[] },
      language: Language,
    ): Effect.Effect<{ meal: Meal; quota: QuotaState }, MealNotFound | NotFood | MealUpstream>;
    /** Drops a food the estimation invented. The meal keeps at least one line. */
    removeItem(
      userId: UserId,
      mealId: string,
      itemId: string,
      learn?: boolean,
    ): Effect.Effect<Meal, Line | LastItem>;
    /**
     * Pulls lines out into a meal of their own, which is how a merge is undone:
     * the occasion guessed wrong, and what was added was really its own meal.
     */
    split(
      userId: UserId,
      mealId: string,
      itemIds: string[],
    ): Effect.Effect<{ left: Meal; taken: Meal }, Line | WholeMeal>;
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
    rescale(
      userId: UserId,
      mealId: string,
      size: ScaleSize,
    ): Effect.Effect<Meal, MealNotFound | NothingMeasured>;
    /**
     * Answers the one question a photo cannot: how it was cooked. The fat the
     * estimate assumed is either confirmed, and stops being a guess, or was
     * never there, and the lines go with what was learned from them.
     */
    confirmCooking(userId: UserId, mealId: string, fat: boolean): Effect.Effect<Meal, MealNotFound | LastItem>;
    /**
     * How much of it was eaten. Everything else assumes the plate came back
     * empty, which is where a good part of the day's error hides.
     */
    setEatenShare(userId: UserId, mealId: string, share: EatenShare): Effect.Effect<Meal, MealNotFound>;
    correct(
      userId: UserId,
      mealId: string,
      text: string,
      language: Language,
    ): Effect.Effect<{ meal: Meal; quota: QuotaState }, MealNotFound | MealUpstream>;
  }
>()('@gloups/server/logging/application/meals') {
  static readonly layer = Layer.effect(
    Meals,
    Effect.gen(function* () {
      const records = yield* MealRecords;
      const allowance = yield* MealAllowance;
      const estimator = yield* MealEstimator;
      const photos = yield* MealPhotos;

      const load = Effect.fnUntraced(function* (userId: UserId, mealId: string) {
        const meal = yield* records.find(userId, mealId);
        if (meal === undefined) return yield* MealNotFound.make({});
        return meal;
      });

      const loadLine = Effect.fnUntraced(function* (userId: UserId, mealId: string, itemId: string) {
        const meal = yield* load(userId, mealId);
        const item = Arr.findFirst(meal.items, (candidate) => candidate.id === itemId);
        if (Option.isNone(item)) return yield* ItemNotFound.make({});
        return { meal, item: item.value };
      });

      /** Spends an analysis on this work, and gives it back when the work fails. */
      const reserved = Effect.fnUntraced(function* <A, E>(
        userId: UserId,
        work: Effect.Effect<A, E>,
      ) {
        const reservedAt = yield* DateTime.nowAsDate;
        const quota = yield* allowance.consume(userId, reservedAt);
        const result = yield* work.pipe(
          Effect.onError(() => (quota.limit === null ? Effect.void : allowance.release(userId, reservedAt))),
        );
        return { quota, result };
      });

      const frequent = Effect.fn('Meals.frequent')(function* (
        userId: UserId,
        mealType?: MealType,
        limit: number = 4,
      ) {
        const recent = yield* records.recent(userId, mealType);
        return frequentMeals(recent, limit);
      });

      const repeat = Effect.fn('Meals.repeat')(function* (
        userId: UserId,
        mealId: string,
        now: Date,
        requestId?: string,
        mealType?: MealType,
      ) {
        const already = yield* records.alreadyLogged(userId, requestId);
        if (already !== null) return already;

        const source = yield* load(userId, mealId);
        const moment =
          mealType ?? (yield* records.timeZone(userId).pipe(Effect.map((timeZone) => mealTypeAt(now, timeZone))));
        return yield* records.insert(
          userId,
          {
            requestId: requestId ?? null,
            eatenAt: now,
            mealType: moment,
            source: source.source,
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
          Arr.map(inOrder(source.items), copyLine),
        );
      });

      const get = Effect.fn('Meals.get')(function* (userId: UserId, mealId: string) {
        const meal = yield* load(userId, mealId);
        return toDomainMeal(meal);
      });

      const photoKey = Effect.fn('Meals.photoKey')(function* (
        userId: UserId,
        mealId: string,
        photoId?: string,
      ) {
        const key = yield* records.photoKey(userId, mealId, photoId);
        if (key === undefined) return yield* MealNotFound.make({});
        return key;
      });

      const remove = Effect.fn('Meals.remove')(function* (userId: UserId, mealId: string) {
        const meal = yield* load(userId, mealId);
        yield* records.remove(meal.id);
        // The rows are gone; no picture of it must outlive them on disk.
        for (const photo of meal.photos ?? []) yield* photos.remove(photo.key);
      });

      const update = Effect.fn('Meals.update')(function* (
        userId: UserId,
        mealId: string,
        patch: { mealType?: MealType; title?: string; eatenAt?: Date },
      ) {
        const existing = yield* load(userId, mealId);

        // Correcting the moment is how a meal noted late is put right, so the hour
        // follows it into that slot. An hour asked for by name always wins.
        const moved =
          patch.eatenAt === undefined &&
          patch.mealType !== undefined &&
          patch.mealType !== existing.mealType
            ? yield* records.place(userId, patch.mealType, existing.eatenAt)
            : patch.eatenAt;

        return yield* records.update(mealId, {
          title: patch.title,
          eatenAt: moved,
          mealType: patch.mealType,
        });
      });

      const swapItem = Effect.fn('Meals.swapItem')(function* (
        userId: UserId,
        mealId: string,
        itemId: string,
        name: string,
        learn: boolean = true,
      ) {
        const { meal, item } = yield* loadLine(userId, mealId, itemId);
        const alternatives = readAlternatives(item.alternatives);
        const found = Arr.findFirst(alternatives, (candidate) => candidate.name === name);
        if (Option.isNone(found)) return yield* AlternativeNotFound.make({});
        const chosen = found.value;

        const swapped = Arr.map(meal.items, (candidate) =>
          candidate.id === itemId ? { ...candidate, ...chosen, confidence: 1 } : candidate,
        );
        const updated = yield* records.changeLine(
          mealId,
          itemId,
          { ...chosen, confidence: 1, alternatives: swappedAlternatives(item, alternatives, name) },
          totalsFor(meal, swapped),
        );

        // The next photo of the same glass should not have to be told twice.
        if (learn) yield* records.noteCorrection(userId, mealId, swapCorrection(item.name, chosen.name));
        return updated;
      });

      const confirmItem = Effect.fn('Meals.confirmItem')(function* (
        userId: UserId,
        mealId: string,
        itemId: string,
      ) {
        const { meal } = yield* loadLine(userId, mealId, itemId);
        const settled = Arr.map(meal.items, (candidate) =>
          candidate.id === itemId ? { ...candidate, confidence: 1 } : candidate,
        );
        return yield* records.changeLine(mealId, itemId, { confidence: 1 }, totalsFor(meal, settled));
      });

      const resize = Effect.fn('Meals.resize')(function* (
        userId: UserId,
        mealId: string,
        itemId: string,
        quantity: number,
        unit?: string,
        learn: boolean = true,
      ) {
        const { meal, item } = yield* loadLine(userId, mealId, itemId);
        if (item.quantity <= 0) return yield* ItemNotMeasurable.make({});

        const { factor, scaled } = resizedLine(item, quantity, unit);
        const lines = Arr.map(meal.items, (line) => (line.id === itemId ? { ...line, ...scaled } : line));
        const updated = yield* records.changeLine(mealId, itemId, scaled, totalsFor(meal, lines));

        // Saying the same portion in other words is not a correction; saying there
        // was more of it is, and it is the only ground truth this app ever gets
        // for free.
        if (learn && factor !== 1) {
          yield* records.notePortionFix(userId, meal.source, item, scaled.quantity, scaled.kcal);
        }
        return updated;
      });

      const create = Effect.fn('Meals.create')(function* (userId: UserId, input: MealEntry, now: Date) {
        const already = yield* records.alreadyLogged(userId, input.requestId);
        if (already !== null) return { meal: already };

        const eatenAt = input.eatenAt ?? now;
        const mealType =
          input.mealType ??
          (yield* records.timeZone(userId).pipe(Effect.map((timeZone) => mealTypeAt(eatenAt, timeZone))));
        return {
          meal: yield* records.insert(
            userId,
            {
              requestId: input.requestId ?? null,
              eatenAt,
              mealType: mealType,
              source: 'manual',
              title: input.title ?? input.items[0].name,
              ...declaredTotals(input.items),
            },
            Arr.map(input.items, (item, position) => ({ ...item, confidence: 1, position })),
          ),
        };
      });

      const addItems = Effect.fn('Meals.addItems')(function* (
        userId: UserId,
        mealId: string,
        input: { text: string } | { items: FavoriteLine[] },
        language: Language,
      ) {
        const meal = yield* load(userId, mealId);

        let quota = yield* allowance.peek(userId);
        let added: FavoriteLine[];
        if ('items' in input) {
          added = input.items;
        } else {
          const spent = yield* reserved(
            userId,
            estimator.foods(userId, input.text, meal.eatenAt, language).pipe(
              Effect.filterOrFail(
                (foods): foods is FavoriteLine[] => foods !== null,
                () => NotFood.make({}),
              ),
            ),
          );
          quota = spent.quota;
          added = spent.result;
        }

        // Added by hand or from a favourite: known values, nothing to vouch for.
        const lines = [...meal.items, ...Arr.map(added, (item) => ({ ...item, confidence: 1 }))];
        const start = meal.items.length;
        const updated = yield* records.addLines(
          mealId,
          Arr.map(added, (item, index) => ({ ...item, confidence: 1, position: start + index })),
          totalsFor(meal, lines),
        );
        return { meal: updated, quota };
      });

      const removeItem = Effect.fn('Meals.removeItem')(function* (
        userId: UserId,
        mealId: string,
        itemId: string,
        learn: boolean = true,
      ) {
        const { meal, item } = yield* loadLine(userId, mealId, itemId);
        if (meal.items.length === 1) return yield* LastItem.make({});

        const lines = Arr.filter(meal.items, (line) => line.id !== itemId);
        const updated = yield* records.removeLines(mealId, [itemId], totalsFor(meal, lines));
        if (!learn) return updated;

        // A food taken out is a food that was never on the plate: the strongest
        // correction of all, and worth learning from as much as a portion. Said in
        // words too when the model was already unsure, so the next photo of the
        // same table does not invent it again.
        yield* records.notePortionFix(userId, meal.source, item, 0, 0);
        if (item.confidence < COUNTED_CONFIDENCE) {
          yield* records.noteCorrection(userId, mealId, removalCorrection(item.name));
        }
        return updated;
      });

      const split = Effect.fn('Meals.split')(function* (userId: UserId, mealId: string, itemIds: string[]) {
        const meal = yield* load(userId, mealId);
        const ordered = inOrder(meal.items);
        const taken = Arr.filter(ordered, (item) => itemIds.includes(item.id));
        const kept = Arr.filter(ordered, (item) => !itemIds.includes(item.id));
        if (taken.length === 0) return yield* ItemNotFound.make({});
        if (kept.length === 0) return yield* WholeMeal.make({});

        return yield* records.split(
          userId,
          mealId,
          Arr.map(taken, (item) => item.id),
          totalsFor(meal, kept),
          {
            eatenAt: dateAt(meal.eatenAt.getTime() + 60_000),
            mealType: meal.mealType,
            source: meal.source,
            title: taken[0].name,
            model: meal.model,
            ...totalsFor(meal, taken),
          },
          Arr.map(taken, copyLine),
        );
      });

      const rescale = Effect.fn('Meals.rescale')(function* (userId: UserId, mealId: string, size: ScaleSize) {
        const meal = yield* load(userId, mealId);
        if (meal.scale === null) return yield* NothingMeasured.make({});

        const factor = scaleSizes[size] / meal.scaleFactor;
        if (factor === 1) return toDomainMeal(meal);

        const scaled = Arr.map(meal.items, (item) => rescaledLine(item, factor));
        return yield* records.rewrite(
          mealId,
          { ...totalsFor(meal, scaled), scaleFactor: scaleSizes[size] },
          scaled,
          ['kcal', 'proteinG', 'carbG', 'fatG', 'fiberG', 'alcoholG'],
        );
      });

      const confirmCooking = Effect.fn('Meals.confirmCooking')(function* (
        userId: UserId,
        mealId: string,
        fat: boolean,
      ) {
        const meal = yield* load(userId, mealId);
        const assumed = Arr.filter(meal.items, (item) => item.hidden);
        if (assumed.length === 0) return toDomainMeal(meal);

        const ids = Arr.map(assumed, (item) => item.id);
        if (fat) return yield* records.settleHidden(mealId, ids);

        const kept = Arr.filter(meal.items, (item) => !item.hidden);
        if (kept.length === 0) return yield* LastItem.make({});

        const updated = yield* records.removeLines(mealId, ids, totalsFor(meal, kept));
        for (const item of assumed) yield* records.notePortionFix(userId, meal.source, item, 0, 0);
        return updated;
      });

      const setEatenShare = Effect.fn('Meals.setEatenShare')(function* (
        userId: UserId,
        mealId: string,
        share: EatenShare,
      ) {
        const meal = yield* load(userId, mealId);

        // Absolute rather than compounding, like the scale: "half left" means half
        // of what was served, however many times it is said.
        const factor = eatenShares[share] / meal.eatenShare;
        if (factor === 1) return toDomainMeal(meal);

        const scaled = Arr.map(meal.items, (item) => servedLine(item, factor));
        return yield* records.rewrite(
          mealId,
          { ...totalsFor(meal, scaled), eatenShare: eatenShares[share] },
          scaled,
          ['quantity', 'grams', 'kcal', 'proteinG', 'carbG', 'fatG', 'fiberG', 'alcoholG'],
        );
      });

      const correct = Effect.fn('Meals.correct')(function* (
        userId: UserId,
        mealId: string,
        text: string,
        language: Language,
      ) {
        const existing = yield* load(userId, mealId);

        // The plate itself, so what the estimate missed can be seen rather than guessed.
        const key = existing.photos?.at(0)?.key;
        const image = key === undefined ? undefined : yield* photos.read(key);

        const { quota, result } = yield* reserved(
          userId,
          estimator.correction(existing, text, userId, image, language),
        );
        return { meal: yield* records.replaceEstimation(userId, mealId, text, result), quota };
      });

      return Meals.of({
        frequent,
        repeat,
        get,
        photoKey,
        remove,
        update,
        swapItem,
        confirmItem,
        resize,
        create,
        addItems,
        removeItem,
        split,
        rescale,
        confirmCooking,
        setEatenShare,
        correct,
      });
    }),
  );
}
