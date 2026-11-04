import { z } from 'zod';

/** A plate the coach portions out: what goes on it, and how much of each. */
export const coachPlateSchema = z.object({
  /** "Ton dîner", "Ton déjeuner". */
  title: z.string().min(1).max(40),
  items: z
    .array(z.object({ name: z.string().min(1).max(60), quantity: z.string().min(1).max(30) }))
    .min(1)
    .max(8),
  totalKcal: z.number().int().nonnegative(),
  proteinG: z.number().int().nonnegative(),
  /** The meal it became once noted from the thread. */
  mealId: z.string().optional(),
});

export type CoachPlate = z.infer<typeof coachPlateSchema>;

/** The sentence the plate is noted from, in the words the analysis already reads. */
export function plateDescription(plate: CoachPlate): string {
  return plate.items.map((item) => `${item.quantity} de ${item.name}`).join(', ');
}
