import * as DateTime from "effect/DateTime";

import { formatTime } from "#format/format";
import type { Speech } from "#i18n/language";

/** When the phone reminds of each, on its own clock. */
export const REMINDER_HOURS = {
  /** A day with nothing on it is worth a word. */
  journal: { hour: 20, minute: 30 },
  /** Late enough to be home from work, early enough to pass a shop. */
  shopping: { hour: 17, minute: 40 },
} as const;

/** Both, written as this phone writes the time. */
export const reminderTimes = ({
  now,
  speech,
}: {
  readonly now: number;
  readonly speech: Speech;
}) => {
  const written = (at: { readonly hour: number; readonly minute: number }) =>
    DateTime.makeZonedUnsafe(now, { timeZone: DateTime.zoneMakeLocal() }).pipe(
      DateTime.setParts(at),
      DateTime.toEpochMillis,
      formatTime(speech)
    );

  return {
    nothing: written(REMINDER_HOURS.journal),
    shopping: written(REMINDER_HOURS.shopping),
  };
};
