import * as Effect from "effect/Effect";

/**
 * The clock the phone shows. The app cuts its days by it, and so does Health.
 */
export const phoneZone = Effect.sync(
  () => new Intl.DateTimeFormat().resolvedOptions().timeZone
);
