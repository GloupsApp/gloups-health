/**
 * The shape every translation must match: the English keys, each holding a
 * string. A key missing from French, or one French has and English lacks, is a
 * type error.
 */
export type Messages<T> = {
  [K in keyof T]: T[K] extends string ? string : Messages<T[K]>;
};
