// What the page of the coach reads, and what it makes of it.
import { GloupsUI } from "@gloups/client/GloupsUI";
import type { Entry } from "@gloups/client/Outbox";
import { shownBody, shownDay } from "@gloups/client/overlay";
import { SavedBody, SavedDay, type SavedMe } from "@gloups/client/saved";
import { Waiting } from "@gloups/client/waiting";
import type { ThreadTurn } from "@gloups/domain/Coach/Conversation.view";
import { dayOf } from "@gloups/domain/Day/Day.id";
import { monthIdOf } from "@gloups/domain/Journal/Month.id";
import type { BookDay } from "@gloups/domain/Journal/MonthBook.view";
import type { PersonId } from "@gloups/domain/Person.id";
import { questionsState } from "@gloups/domain/rules/quota";
import * as Arr from "effect/Array";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import type * as Query from "effect/ui/Query";

interface Reader {
  readonly person: PersonId;
  /** The calendar day it is on the phone. */
  readonly today: string;
}

/** The day being lived, the body, and what waits to change them. */
export const present = {
  body: {
    query: SavedBody,
    args: ({ props }: { readonly props: Reader }) => ({ person: props.person }),
  },
  day: {
    query: SavedDay,
    args: ({ props }: { readonly props: Reader }) => ({
      day: dayOf(props.person, props.today),
    }),
  },
  outbox: { query: Waiting, args: () => ({}) },
} as const;

/** What waits on this phone. */
export const entriesOf = (
  outbox: Query.Result<typeof Waiting>
): readonly Entry[] =>
  outbox.pipe(
    AsyncResult.value,
    Option.match({ onNone: () => [], onSome: ({ entries }) => entries })
  );

/** The day and the body as the person left them. None before the server ever answered. */
export const presentOf = ({
  person,
  queries,
  today,
}: Reader & {
  readonly queries: {
    readonly body: Query.Result<typeof SavedBody>;
    readonly day: Query.Result<typeof SavedDay>;
    readonly outbox: Query.Result<typeof Waiting>;
  };
}) => {
  const entries = entriesOf(queries.outbox);

  return Option.all({
    body: AsyncResult.value(queries.body),
    day: AsyncResult.value(queries.day),
  }).pipe(
    Option.map(({ body, day }) => ({
      body: shownBody({ entries, person, sheet: Option.some(body) }),
      day: shownDay({
        day: dayOf(person, today),
        entries,
        sheet: Option.some(day),
      }),
    }))
  );
};

/** The args of the books of these months. */
export const booksOf = ({
  months,
  person,
}: {
  readonly person: PersonId;
  readonly months: readonly string[];
}) => Arr.map(months, (month) => ({ key: monthIdOf(person, month) }));

export type Books = readonly {
  readonly result: Query.Result<typeof GloupsUI.MonthBook>;
}[];

/** The days of each book, none for one that has not come. */
export const daysOf = (books: Books): Option.Option<readonly BookDay[]>[] =>
  Arr.map(books, ({ result }) =>
    result.pipe(
      AsyncResult.value,
      Option.map(({ state }) =>
        Option.match(state, { onNone: () => [], onSome: ({ days }) => days })
      )
    )
  );

type Thread = Query.Result<typeof GloupsUI.Conversation>;

/** What the conversation last said. */
const saidIn = (thread: Thread) =>
  thread.pipe(
    AsyncResult.value,
    Option.flatMap(({ state }) => state)
  );

/** The turns, latest first. */
export const turnsOf = (thread: Thread): readonly ThreadTurn[] =>
  thread.pipe(
    saidIn,
    Option.match({ onNone: () => [], onSome: ({ turns }) => turns })
  );

/** The challenge of the week, or the last one chosen. */
export const leverOf = (thread: Thread) =>
  thread.pipe(
    saidIn,
    Option.match({ onNone: () => null, onSome: ({ lever }) => lever })
  );

/** Whether it cannot be followed for a while, rather than refused. */
export const isPassing = (thread: Thread): boolean =>
  thread.pipe(
    AsyncResult.error,
    Option.exists(({ _tag }) => _tag === "Unknown" || _tag === "TimedOut")
  );

/** The questions left this week. Null without a limit, or while it is not known. */
export const remainingOf = ({
  me,
  moment,
}: {
  readonly me: Query.Result<typeof SavedMe>;
  readonly moment: { readonly now: number } | null;
}): number | null =>
  me.pipe(
    AsyncResult.value,
    Option.flatMap(({ state }) => state),
    Option.map((account) =>
      moment === null ? null : questionsState(account, moment.now).remaining
    ),
    Option.getOrNull
  );
