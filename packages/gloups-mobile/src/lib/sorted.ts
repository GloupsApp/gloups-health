/**
 * A sorted copy. The Hermes build the app ships has no Array.prototype.toSorted
 * (Jest runs on Node, which does), so this copies and sorts in place instead.
 */
export const sorted = <T>(
  items: Iterable<T>,
  compare?: (left: T, right: T) => number
): T[] => [...items].sort(compare);
