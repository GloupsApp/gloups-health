import type { OutboxState } from "@gloups/client/Outbox";
import {
  type AccountState,
  newAccount,
} from "@gloups/domain/Account/Account.state";
import type { HabitsState } from "@gloups/domain/Journal/Habits.state";
import { analysesState, type QuotaState } from "@gloups/domain/rules/quota";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";

import type { PhoneTime } from "#sync/clock";

/** A sheet of the server, saved or fresh, as the `shown…` functions take it. */
export const sheetOf = AsyncResult.value;

const nothingWaits: Pick<OutboxState, "dropped" | "entries"> = {
  dropped: [],
  entries: [],
};

/** What waits on this phone, nothing before it is read. */
export const outboxOf = <E>(outbox: AsyncResult.AsyncResult<OutboxState, E>) =>
  outbox.pipe(
    AsyncResult.value,
    Option.getOrElse(() => nothingWaits)
  );

export const entriesOf = <E>(outbox: AsyncResult.AsyncResult<OutboxState, E>) =>
  outboxOf(outbox).entries;

/** The person's latest meals, newest first. */
export const mealsOf = <E>(
  habits: AsyncResult.AsyncResult<
    { readonly state: Option.Option<HabitsState> },
    E
  >
) =>
  AsyncResult.value(habits).pipe(
    Option.flatMap(({ state }) => state),
    Option.match({ onNone: () => [], onSome: ({ meals }) => meals })
  );

/** Whether the server answers: what it last said is fresh. */
export const answers = <A, E>(sheet: AsyncResult.AsyncResult<A, E>): boolean =>
  AsyncResult.isSuccess(sheet) && !sheet.waiting;

/** What is left of the free plan today. Unknown until the account was read. */
export const analysesOf = <E>({
  at,
  me,
}: {
  readonly me: AsyncResult.AsyncResult<
    { readonly state: Option.Option<AccountState> },
    E
  >;
  readonly at: PhoneTime | null;
}): QuotaState | null =>
  at === null
    ? null
    : AsyncResult.value(me).pipe(
        // Nothing was said of a new account yet.
        Option.map(({ state }) => Option.getOrElse(state, () => newAccount)),
        Option.map(analysesState(at.now)),
        Option.getOrNull
      );
