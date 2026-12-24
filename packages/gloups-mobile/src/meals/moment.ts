import { dayOf } from "@gloups/domain/Day/Day.id";
import type { PersonId } from "@gloups/domain/Person.id";
import { atWallClock } from "@gloups/domain/rules/calendar";

import type { PhoneTime } from "#sync/clock";

const NOON = 12 * 60;

interface Noted {
  readonly at: PhoneTime;
  /** The past day it is added to. Without it, the meal is eaten now. */
  readonly date: string | undefined;
}

/** When a meal is noted at: now, or noon of the past day. */
export const notedAt = ({ at: { now, zone }, date }: Noted): number =>
  date === undefined ? now : atWallClock(date, NOON, zone);

/** The day a meal goes to. */
export const dayAt = ({
  at,
  date,
  person,
}: Noted & { readonly person: PersonId }) => dayOf(person, date ?? at.date);
