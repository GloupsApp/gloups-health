import type { GloupsUI } from "@gloups/client/GloupsUI";
// What the pages of the kitchen read, as the person left it.
import type { OutboxState } from "@gloups/client/Outbox";
import { shownDay, shownShopping } from "@gloups/client/overlay";
import {
  type AccountState,
  newAccount,
} from "@gloups/domain/Account/Account.state";
import type { DayId } from "@gloups/domain/Day/Day.id";
import { dateOf } from "@gloups/domain/Day/Day.id";
import type { DayState } from "@gloups/domain/Day/Day.state";
import type { ShoppingState } from "@gloups/domain/Kitchen/Shopping.state";
import type { PersonId } from "@gloups/domain/Person.id";
import * as Arr from "effect/Array";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";

type Read<A> = AsyncResult.AsyncResult<A, unknown>;
type Snapshot<
  View extends { readonly SnapshotSchema: { readonly Type: unknown } },
> = View["SnapshotSchema"]["Type"];

/** What a sheet of the server last said: none before the phone ever saw it. */
export const stateOf = <State>(
  sheet: Read<{ readonly state: Option.Option<State> }>
): Option.Option<State> =>
  sheet.pipe(
    AsyncResult.value,
    Option.flatMap(({ state }) => state)
  );

/** The account: none until someone answered, and a new one when nothing was said of it yet. */
export const accountOf = (
  me: Read<Snapshot<typeof GloupsUI.Me>>
): Option.Option<AccountState> =>
  me.pipe(
    AsyncResult.value,
    Option.map(({ state }) => Option.getOrElse(state, () => newAccount))
  );

const entriesOf = (outbox: Read<OutboxState>): OutboxState["entries"] =>
  outbox.pipe(
    AsyncResult.value,
    Option.match({ onNone: () => [], onSome: ({ entries }) => entries })
  );

export interface DayRead {
  readonly date: string;
  readonly day: DayState;
}

/** Each day with what is written on it, network or not. */
export const daysOf = ({
  days,
  outbox,
}: {
  readonly days: readonly {
    readonly args: { readonly day: DayId };
    readonly result: Read<Snapshot<typeof GloupsUI.DaySheet>>;
  }[];
  readonly outbox: Read<OutboxState>;
}): readonly DayRead[] => {
  const entries = entriesOf(outbox);

  return Arr.map(days, ({ args: { day }, result }) => ({
    date: dateOf(day),
    day: shownDay({ day, entries, sheet: AsyncResult.value(result) }),
  }));
};

/** The shopping list, and what is always at home. */
export const shoppingOf = ({
  outbox,
  person,
  shopping,
}: {
  readonly person: PersonId;
  readonly shopping: Read<Snapshot<typeof GloupsUI.ShoppingSheet>>;
  readonly outbox: Read<OutboxState>;
}): ShoppingState =>
  shownShopping({
    entries: entriesOf(outbox),
    person,
    sheet: AsyncResult.value(shopping),
  });

export const toBuy = ({ items }: ShoppingState): number =>
  Arr.filter(items, ({ checked }) => !checked).length;

/** Whether the phone never saw it, and nobody answers. */
export const isUnreached = (result: Read<unknown>): boolean =>
  AsyncResult.isFailure(result) &&
  result.pipe(AsyncResult.value, Option.isNone);
