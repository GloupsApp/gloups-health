/** React Native provides a monotonic clock without the browser Performance API. */
export const telemetryNow = () => {
  // SAFETY: React Native provides this optional clock; no browser-specific methods are assumed.
  const clock = (
    globalThis as typeof globalThis & { performance?: { now: () => number } }
  ).performance;

  return clock?.now() ?? Date.now();
};
