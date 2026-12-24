import * as Domain from '@alchemy.run/domain';
import * as Clock from 'effect/Clock';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { Account } from '../Account/Account.aggregate.ts';
import { AccountDirectory } from '../AccountDirectory.external.ts';
import { Body } from '../Body/Body.aggregate.ts';
import { CurrentPerson } from '../CurrentPerson.context.ts';
import { Shelf } from '../Journal/Shelf.view.ts';
import { Favorites } from '../Kitchen/Favorites.aggregate.ts';
import { ShoppingList } from '../Kitchen/ShoppingList.aggregate.ts';
import { Session } from '../Session.middleware.ts';
import { Throttle } from '../Throttle.middleware.ts';
import { ExportedAccount, exportedAccount } from './exported.ts';

/** What is kept of whoever asks, but for their days and their words with the coach: `ExportMonth` and `ExportCoach` give those. */
export class ExportAccount extends Domain.Query(
  'ExportAccount',
  { success: ExportedAccount, waitsFor: [Shelf], middleware: [Session, Throttle] },
  { description: "The person's own account, body and favourites, and the months there are days to export of." },
) {}

export const ExportAccountLive = ExportAccount.toLayer(
  Effect.gen(function* () {
    const accounts = yield* Account;
    const bodies = yield* Body;
    const lists = yield* ShoppingList;
    const pinned = yield* Favorites;
    const shelves = yield* Shelf;
    const directory = yield* AccountDirectory;
    return Effect.fn(function* () {
      const { personId: person } = yield* CurrentPerson;
      const kept = yield* Effect.all(
        {
          account: accounts.get(person),
          body: bodies.get(person),
          list: lists.get(person),
          pinned: pinned.get(person),
          shelf: Effect.orDie(shelves.get(person)),
          email: directory.email({ person }),
          signInWays: directory.signInWays({ person }),
          now: Clock.currentTimeMillis,
        },
        { concurrency: 'unbounded' },
      );
      return exportedAccount({
        ...kept,
        favorites: kept.pinned.favorites,
        pantry: kept.list.pantry,
        months: Option.match(kept.shelf, { onNone: () => [], onSome: ({ months }) => months }),
      });
    });
  }),
);
