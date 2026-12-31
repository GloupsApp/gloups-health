import type { Entry } from "@gloups/client/Outbox";
import type { Reading, ReadingFailure } from "@gloups/domain/Day/Reading";
import { photosOf, sourceOf } from "@gloups/domain/Day/Reading";
import type { MealType } from "@gloups/domain/rules/meal";
import * as Arr from "effect/Array";
import * as Num from "effect/Number";
import * as Predicate from "effect/Predicate";
import * as Str from "effect/String";

import { t } from "#i18n/index";
import type { Look } from "#kit/theme";

import { MealPhoto } from "../../cards/MealPhoto.ts";
import { MealRow, PICTURE } from "../../cards/MealRow.ts";

/** Why nothing came of it, in the words of the page that shows it whole. */
const FAILED = {
  // Never of a new meal, the only kind shown here.
  changed: "logging.log.trouble.error.title",
  no_food: "logging.log.trouble.nofood.title",
  unavailable: "logging.log.trouble.unavailable.title",
  unreadable: "logging.log.trouble.unreadable.title",
  used_up: "logging.log.trouble.usedUp.title",
} as const satisfies Record<ReadingFailure, string>;

/** The readings that still wait on this phone for a network. */
export const waitingReadings = (
  entries: readonly Entry[]
): ReadonlySet<string> =>
  new Set(
    Arr.flatMap(entries, ({ committed, draft: { write } }) =>
      committed === null && Predicate.isTagged(write, "AskEstimate")
        ? [write.readingId]
        : []
    )
  );

/**
 * A plate being read, as a row where its meal will be. It fills in food by
 * food; one nothing came of stays, to be tried again or taken away.
 */
export const ReadingRow = <Msg>(
  h: Look<Msg>,
  {
    isWaiting,
    mealType,
    onOpen,
    reading: { aim, failed, foods, mealId },
  }: {
    readonly reading: Reading;
    readonly mealType: MealType;
    /** Whether it still waits on this phone for a network. */
    readonly isWaiting: boolean;
    readonly onOpen: Msg;
  }
) => {
  const { language } = h.reads.app;
  const names = Arr.join(
    Arr.map(foods, ({ name }) => name),
    ", "
  );
  const isWritten =
    Predicate.isTagged(aim, "NewMeal") &&
    Predicate.isTagged(aim.evidence, "Words");
  const plate = t(
    language,
    failed === null
      ? "logging.analysingSheet.lookingAtPlate"
      : "logging.analysingSheet.unread"
  );
  const seen = Str.isNonEmpty(names) ? names : plate;
  const title = isWritten
    ? t(language, "logging.analysingSheet.quoted", { what: aim.evidence.text })
    : seen;
  const going = isWaiting
    ? t(language, "logging.mealCard.pending")
    : t(language, "logging.analysingSheet.busy");
  const caption = failed === null ? going : t(language, FAILED[failed]);

  const kcal = Arr.isReadonlyArrayEmpty(foods)
    ? null
    : Num.sumAll(Arr.map(foods, ({ portion }) => portion.kcal));

  return MealRow(h, {
    caption:
      isWritten && failed === null && Str.isNonEmpty(names) ? names : caption,
    id: `reading:${mealId}`,
    kcal: failed === null ? kcal : undefined,
    label: `${title}, ${caption}`,
    lines: 2,
    onPress: onOpen,
    picture: MealPhoto(h, {
      ...PICTURE,
      mealType,
      photo: isWaiting ? undefined : photosOf(aim)[0],
      source: sourceOf(aim),
    }),
    sign: "chevron",
    title,
  });
};
