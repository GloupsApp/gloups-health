import { Outbox } from "@gloups/client/Outbox";
import { shownShopping } from "@gloups/client/overlay";
import { SavedShopping } from "@gloups/client/saved";
import type { PersonId } from "@gloups/domain/Person.id";
import * as Effect from "effect/Effect";
import * as Predicate from "effect/Predicate";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Stream from "effect/Stream";

/** The shopping list as the phone shows it, what waits for a network included. */
export const shoppingOf = (person: PersonId) =>
  Outbox.pipe(
    Effect.map(({ changes }) =>
      Stream.zipLatest(
        // With nothing saved and no network, what waits is still known.
        SavedShopping.changes({ person }).pipe(
          Stream.filter(Predicate.not(AsyncResult.isInitial))
        ),
        changes
      ).pipe(
        Stream.map(
          ([sheet, { entries }]) =>
            shownShopping({ entries, person, sheet: AsyncResult.value(sheet) })
              .items
        )
      )
    ),
    Stream.unwrap
  );
