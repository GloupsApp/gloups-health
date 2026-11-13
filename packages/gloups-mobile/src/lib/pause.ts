/**
 * Waits a moment. React Native has no promise-based timer, and Promise.withResolvers
 * is not known to exist in the Hermes build the app ships, so this wraps setTimeout.
 */
export const pause = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
