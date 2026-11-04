import type { PrismaService } from '../prisma/prisma.service';
import { describeHabits, frequentHabits, matchingHabits } from './habits';
import { describePortions, learnedPortions } from './portions';

/** Enough to cover a season of routine without dragging the whole journal in. */
const LOOKBACK_MEALS = 120;
const RECENT_CORRECTIONS = 5;
/** Enough fixes to see a pattern without dragging in a habit long abandoned. */
const LOOKBACK_FIXES = 60;

/** Everything personal that reaches the prompt, and so the cache key. */
export interface PersonalContext {
  corrections: string[];
  habits: string;
  /** The portions this person keeps putting right, in their own numbers. */
  portions: string;
}

/**
 * The lines this person has already accepted, and what they have told the
 * model it got wrong. Given a sentence, the habits are the ones its words
 * point at; given a photo, they are simply the plates that come back most
 * often, since nothing has been named yet.
 */
export async function personalContext(
  prisma: PrismaService,
  userId: string,
  text?: string,
): Promise<PersonalContext> {
  const [corrections, meals, fixes] = await Promise.all([
    prisma.correction.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: RECENT_CORRECTIONS,
      select: { text: true },
    }),
    prisma.meal.findMany({
      where: { userId, status: 'ANALYZED' },
      orderBy: { eatenAt: 'desc' },
      take: LOOKBACK_MEALS,
      select: {
        title: true,
        items: {
          orderBy: { position: 'asc' },
          select: {
            name: true,
            quantity: true,
            unit: true,
            kcal: true,
            proteinG: true,
            carbG: true,
            fatG: true,
            fiberG: true,
          },
        },
      },
    }),
    prisma.portionFix.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: LOOKBACK_FIXES,
      select: { name: true, unit: true, saidQuantity: true, realQuantity: true },
    }),
  ]);

  return {
    portions: describePortions(learnedPortions(fixes)),
    corrections: corrections.map((correction) => correction.text),
    habits: describeHabits(
      text === undefined ? frequentHabits(meals) : matchingHabits(meals, text),
    ),
  };
}
