import * as Cloudflare from '@alchemy.run/cloudflare';
import { Day } from '@gloups/domain/Day/Day.aggregate';
import { dayOf } from '@gloups/domain/Day/Day.id';
import { photosOf } from '@gloups/domain/Day/Reading';
import { monthIdOf } from '@gloups/domain/Journal/Month.id';
import { MonthBook } from '@gloups/domain/Journal/MonthBook.view';
import { Shelf } from '@gloups/domain/Journal/Shelf.view';
import { PersonId } from '@gloups/domain/Person.id';
import { RuntimeContext } from 'alchemy';
import * as Http from 'alchemy/Http';
import { Array as Arr, Effect, Layer, Option, Schema } from 'effect';
import { HttpApi, HttpApiBuilder, HttpApiEndpoint, HttpApiGroup } from 'effect/http-api';
import { OwnerOnly, ownerOnly } from '../Edge/OwnerOnly.ts';
import { AccountsDb } from '../Identity/AccountsDb.ts';
import { Settings } from '../Settings.ts';

/*
 * The photos that people's meals name, for `scripts/list-named-photos.ts`. Only
 * the journal knows, and it is read one person at a time. What this leaves out,
 * `purge-orphan-photos.ts` deletes.
 */

/** A month of the journal has not caught up with its days, so nobody can say what they name. */
export class JournalBehind extends Schema.TaggedError<JournalBehind, { readonly brand: unique symbol }>()(
  'JournalBehind',
  {},
  { httpApiStatus: 503 },
) {}

const Month = Schema.String.check(Schema.isPattern(/^\d{4}-\d{2}$/u));

const named = HttpApiGroup.make('named')
  .add(HttpApiEndpoint.get('people', '/owner/people', { success: Schema.Array(PersonId) }))
  .add(
    HttpApiEndpoint.get('months', '/owner/people/:person/months', {
      params: { person: PersonId },
      success: Schema.Array(Month),
    }),
  )
  .add(
    HttpApiEndpoint.get('photos', '/owner/people/:person/months/:month/photos', {
      params: { person: PersonId, month: Month },
      success: Schema.Array(Schema.String),
      error: JournalBehind,
    }),
  )
  .middleware(OwnerOnly);

export class NamedPhotosApi extends HttpApi.make('gloups-named-photos').add(named) {}

const NamedEdge = HttpApiBuilder.group(
  NamedPhotosApi,
  'named',
  Effect.fnUntraced(function* (handlers) {
    const db = yield* Cloudflare.D1.QueryDatabase(AccountsDb);
    const shelves = yield* Shelf;
    const books = yield* MonthBook;
    const days = yield* Day;
    return handlers
      .handle('people', () =>
        db
          .prepare('SELECT id FROM "user" ORDER BY id')
          .all<{ readonly id: PersonId }>()
          .pipe(Effect.map(({ results }) => Arr.map(results, ({ id }) => id))),
      )
      .handle('months', ({ params: { person } }) =>
        shelves.get(person).pipe(
          Effect.orDie,
          Effect.map(Option.match({ onNone: () => [], onSome: ({ months }) => months })),
        ),
      )
      .handle(
        'photos',
        Effect.fnUntraced(function* ({ params: { month, person } }) {
          const book = yield* Effect.orDie(books.get(monthIdOf(person, month)));
          // The shelf hears of a day before its month does.
          if (Option.isNone(book)) return yield* JournalBehind.make({});
          const named = yield* Effect.forEach(
            book.value.days,
            ({ date }) =>
              Effect.map(days.get(dayOf(person, date)), ({ meals, reading }) => [
                ...Arr.flatMap(meals, ({ photos }) => photos),
                // A plate still being read, or that could not be, is no meal yet and can become one.
                ...Arr.flatMap(reading, ({ aim }) => photosOf(aim)),
              ]),
            { concurrency: 10 },
          );
          return Arr.dedupe(Arr.flatten(named));
        }),
      );
  }),
);

/** Served only to whoever holds the owner's secret, and to nobody while there is none. */
export const NamedPhotos = Settings.pipe(
  Effect.map(({ ownerSecret }) =>
    NamedPhotosApi.pipe(HttpApiBuilder.layer, Layer.provide(NamedEdge), Layer.provide(ownerOnly(ownerSecret))),
  ),
  Layer.unwrap,
  Layer.provide([Http.Platform, RuntimeContext.phantom]),
);
