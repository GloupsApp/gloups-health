import { mealSchema, parse } from "@gloups/contracts";
import type {
  FavoriteLine,
  Meal,
  MealType,
  ScaleSize,
} from "@gloups/contracts";

import type { QuotaState } from "@/store/analysis";

import { apiFetch } from "./client";

const json = (body: unknown): RequestInit => ({
  body: JSON.stringify(body),
  headers: { "content-type": "application/json" },
  method: "POST",
});

/**
 * Changes how much was eaten. A rule of three, so it costs no analysis. A unit
 * says the same portion in other words, and leaves the values alone.
 */
export async function resizeMealItem(
  mealId: string,
  itemId: string,
  quantity: number,
  unit?: string
): Promise<Meal> {
  const updated = await apiFetch<unknown>(`/meals/${mealId}/items/${itemId}`, {
    body: JSON.stringify({ quantity, unit }),
    headers: { "content-type": "application/json" },
    method: "PATCH",
  });

  return parse(mealSchema, updated);
}

/** Takes one of the foods the model offered instead. Costs no analysis. */
export async function swapMealItem(
  mealId: string,
  itemId: string,
  name: string
): Promise<Meal> {
  const updated = await apiFetch<unknown>(
    `/meals/${mealId}/items/${itemId}/swap`,
    json({ name })
  );

  return parse(mealSchema, updated);
}

/** Says a line the model could not name was right: it starts counting. */
export async function confirmMealItem(
  mealId: string,
  itemId: string
): Promise<Meal> {
  const updated = await apiFetch<unknown>(
    `/meals/${mealId}/items/${itemId}/confirm`,
    {
      method: "POST",
    }
  );

  return parse(mealSchema, updated);
}

/** Known values cost nothing; a sentence spends an analysis. */
export async function addMealItems(
  mealId: string,
  input: { text: string } | { items: FavoriteLine[] }
): Promise<{ meal: Meal; quota: QuotaState }> {
  const payload = await apiFetch<{ meal: unknown; quota: QuotaState }>(
    `/meals/${mealId}/items`,
    json(input)
  );

  return { meal: parse(mealSchema, payload.meal), quota: payload.quota };
}

export async function removeMealItem(
  mealId: string,
  itemId: string
): Promise<Meal> {
  const updated = await apiFetch<unknown>(`/meals/${mealId}/items/${itemId}`, {
    method: "DELETE",
  });

  return parse(mealSchema, updated);
}

/** Pulls lines back out into a meal of their own, undoing a merge. */
export async function splitMeal(
  mealId: string,
  itemIds: string[]
): Promise<{ left: Meal; taken: Meal }> {
  const payload = await apiFetch<{ left: unknown; taken: unknown }>(
    `/meals/${mealId}/split`,
    json({ itemIds })
  );

  return {
    left: parse(mealSchema, payload.left),
    taken: parse(mealSchema, payload.taken),
  };
}

/** Argues with what a photo judged the portions against. */
export async function rescaleMeal(
  mealId: string,
  size: ScaleSize
): Promise<Meal> {
  return parse(
    mealSchema,
    await apiFetch<unknown>(`/meals/${mealId}/scale`, json({ size }))
  );
}

/** Answers whether the cooking fat the estimate assumed was really there. */
export async function confirmCooking(
  mealId: string,
  fat: boolean
): Promise<Meal> {
  return parse(
    mealSchema,
    await apiFetch<unknown>(`/meals/${mealId}/cooking`, json({ fat }))
  );
}

/**
 * Files a meal under another moment of the day. The hour follows the moment
 * server-side, so a breakfast noted at noon lands where breakfasts live.
 */
export async function setMealMoment(
  mealId: string,
  mealType: MealType
): Promise<Meal> {
  const updated = await apiFetch<unknown>(`/meals/${mealId}`, {
    body: JSON.stringify({ mealType }),
    headers: { "content-type": "application/json" },
    method: "PATCH",
  });

  return parse(mealSchema, updated);
}

/** Moves a meal to the hour it was actually eaten. */
export async function setMealTime(
  mealId: string,
  eatenAt: Date
): Promise<Meal> {
  const updated = await apiFetch<unknown>(`/meals/${mealId}`, {
    body: JSON.stringify({ eatenAt: eatenAt.toISOString() }),
    headers: { "content-type": "application/json" },
    method: "PATCH",
  });

  return parse(mealSchema, updated);
}
