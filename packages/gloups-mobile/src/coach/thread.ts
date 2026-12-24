import type { ThreadTurn } from "@gloups/domain/Coach/Conversation.view";
import { plateMealId } from "@gloups/domain/Coach/Turn.id";
import { addDays, dayKey } from "@gloups/domain/rules/calendar";
import * as Arr from "effect/Array";

import { formatTime } from "#format/format";
import { dateFormat } from "#i18n/format";
import { t } from "#i18n/index";
import type { Speech } from "#i18n/language";
import type { PhoneTime } from "#sync/clock";

/** A turn that came to nothing: its question goes back to the person instead. */
export const isUnanswered = ({ meals, status, text }: ThreadTurn): boolean =>
  (status === "failed" || status === "cancelled") &&
  text === "" &&
  meals.length === 0;

/** Its plate was noted, and the meal it makes is still being read. */
export const isPlateRead = ({ id, meals, plate }: ThreadTurn): boolean =>
  plate !== null &&
  plate.mealId === plateMealId(id) &&
  !Arr.some(meals, (meal) => meal.id === plate.mealId && !meal.undone);

/** A pause this long gets its time written above the next question. */
const STAMP_GAP_MS = 60 * 60_000;

/** "Today 6:52 PM", "Yesterday 9:05 AM", "October 12 6:52 PM". */
const stampOf = (
  at: number,
  {
    date: today,
    language,
    locale,
    zone,
  }: Pick<PhoneTime, "date" | "zone"> & Speech
): string => {
  const time = formatTime(at, { language, locale });
  const date = dayKey(at, zone);

  if (date >= today) {
    return `${t(language, "planning.coach.stamp.today")} ${time}`;
  }

  return date === addDays(today, -1)
    ? `${t(language, "planning.coach.stamp.yesterday")} ${time}`
    : `${dateFormat({ day: "numeric", month: "long" }, locale).format(at)} ${time}`;
};

/** The time to write above each turn, null where it follows the one before. Oldest first. */
export const stampsOf = ({
  turns,
  ...reader
}: Pick<PhoneTime, "date" | "zone"> &
  Speech & {
    readonly turns: readonly Pick<ThreadTurn, "askedAt">[];
  }): (string | null)[] =>
  Arr.map(turns, ({ askedAt }, index) => {
    const before = turns[index - 1];

    return before !== undefined && askedAt - before.askedAt <= STAMP_GAP_MS
      ? null
      : stampOf(askedAt, reader);
  });
