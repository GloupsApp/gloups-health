/**
 * Runs `step` on each item, each once the one before has settled, and stops at
 * the first failure, as a `for` loop awaiting each step would. For work that
 * must not overlap: a prepared statement, a file written after another.
 */
export const inTurn = async <T, R>(
  items: Iterable<T>,
  step: (item: T) => Promise<R>
): Promise<void> => {
  const iterator = items[Symbol.iterator]();

  const advance = async (): Promise<void> => {
    const result = iterator.next();

    if (result.done === true) {
      return;
    }

    await step(result.value);
    await advance();
  };

  await advance();
};
