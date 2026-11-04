/**
 * A past day is judged with the body and the corrections it had then: read
 * with today's profile, every day before a lost kilo would lose its objective
 * too, and the history would say the person overate when they did not.
 */

/** The last reading at or before the instant, from readings in time order; null before the first. */
export function weightAt(weights: { measuredAt: Date; kg: number }[], at: Date): number | null {
  let low = 0;
  let high = weights.length - 1;
  let found: number | null = null;
  while (low <= high) {
    const middle = (low + high) >> 1;
    if (weights[middle].measuredAt <= at) {
      found = weights[middle].kg;
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }
  return found;
}

/**
 * The review correction in force at the instant, walked back from today's:
 * what was added since is taken off, and what was undone since was still on.
 */
export function adjustAt(
  adjustments: { createdAt: Date; deltaKcal: number; undoneAt: Date | null }[],
  at: Date,
  current: number,
): number {
  let adjust = current;
  for (const one of adjustments) {
    if (one.createdAt > at && one.undoneAt === null) adjust -= one.deltaKcal;
    else if (one.createdAt <= at && one.undoneAt !== null && one.undoneAt > at) adjust += one.deltaKcal;
  }
  return adjust;
}
