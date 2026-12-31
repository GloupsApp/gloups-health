// The curves today's drawings move along. Those of the kit are steeper.
export const linear = (at: number) => at;

/** Slow at both ends. */
export const easeInOut = (at: number) =>
  at < 0.5 ? 2 * at * at : 1 - 2 * (1 - at) ** 2;

/** Fast, then slower and slower. */
export const easeOut = (power: number) => (at: number) => 1 - (1 - at) ** power;
