/** Waits a moment: React Native has no promise-based timer. */
export const pause = (ms: number): Promise<void> => {
  const { promise, resolve } = Promise.withResolvers<undefined>();

  setTimeout(() => resolve(undefined), ms);

  return promise;
};
