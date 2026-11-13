/** Runs the step on each item, each one after the previous one settles. */
export const inTurn = async <T>(
  items: readonly T[],
  step: (item: T) => Promise<void>
): Promise<void> => {
  if (items.length === 0) {
    return;
  }

  const [first, ...rest] = items;

  await step(first);
  await inTurn(rest, step);
};
