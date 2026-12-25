import * as Cloudflare from '@alchemy.run/cloudflare';
import { CurrentPerson } from '@gloups/domain/CurrentPerson.context';
import { Erasure } from '@gloups/domain/Erasure/Erasure.aggregate';
import { PersonId } from '@gloups/domain/Person.id';
import { Session, Unauthorized } from '@gloups/domain/Session.middleware';
import { Throttle } from '@gloups/domain/Throttle.middleware';
import { RuntimeContext } from 'alchemy';
import * as Http from 'alchemy/Http';
import { Array as Arr, ByteSize, Effect, Layer, Option, Record as Rec } from 'effect';
import { Digest } from 'effect/crypto';
import { Headers as HttpHeaders, HttpRouter, HttpServerRequest, HttpServerResponse } from 'effect/http';
import { HttpApiBuilder } from 'effect/http-api';
import { isOwner, ownerOnly } from '../Edge/OwnerOnly.ts';
import { AccountsDb } from '../Identity/AccountsDb.ts';
import { LibraryDb } from '../Library/LibraryDb.ts';
import { PhotosBucket } from '../Photos/PhotosBucket.ts';
import { Settings } from '../Settings.ts';
import { type Copied, COPIED, CutoverApi, CutoverJournal, JOURNAL_PATH, PAGE, PERSON_HEADER, Row } from './CutoverApi.ts';
import { bringer } from './histories.ts';

const AT_ONCE = 10;

const LIBRARY: ReadonlyArray<Copied> = ['product', 'additive', 'estimate'];

const quoted = (name: string) => `"${name}"`;

const TablesEdge = HttpApiBuilder.group(
  CutoverApi,
  'tables',
  Effect.fnUntraced(function* (handlers) {
    const accounts = yield* Cloudflare.D1.QueryDatabase(AccountsDb);
    const library = yield* Cloudflare.D1.QueryDatabase(LibraryDb);
    const holding = (table: Copied) => (Arr.contains(LIBRARY, table) ? library : accounts);
    return handlers
      .handle(
        'write',
        Effect.fnUntraced(function* ({ params: { table }, payload: { rows } }) {
          if (rows.length === 0) return { written: 0 };
          const db = holding(table);
          const results = yield* db.batch(
            Arr.map(rows, (row) => {
              const columns = Rec.keys(row);
              return db
                .prepare(
                  `INSERT INTO ${quoted(table)} (${Arr.join(Arr.map(columns, quoted), ', ')})
                   VALUES (${Arr.join(Arr.map(columns, () => '?'), ', ')}) ON CONFLICT DO NOTHING`,
                )
                .bind(...Rec.values(row));
            }),
          );
          return { written: Arr.reduce(results, 0, (sum, { meta }) => sum + meta.changes) };
        }),
      )
      .handle(
        'read',
        Effect.fnUntraced(function* ({ params: { table }, query: { after } }) {
          const key = quoted(COPIED[table]);
          const { results } = yield* holding(table)
            .prepare(`SELECT * FROM ${quoted(table)} WHERE ${key} > ? ORDER BY ${key} LIMIT ${PAGE}`)
            .bind(after)
            .all<Row>();
          return results;
        }),
      );
  }),
);

const JournalEdge = HttpApiBuilder.group(
  CutoverApi,
  'journal',
  Effect.fnUntraced(function* (handlers) {
    const bring = yield* bringer;
    const erasures = yield* Erasure;
    return handlers
      .handle('bring', ({ payload: { histories, write } }) =>
        Effect.forEach(histories, (history) => bring({ history, write }), { concurrency: AT_ONCE }),
      )
      .handle('erased', ({ payload: { people } }) =>
        Effect.filter(people, (person) => Effect.map(erasures.get(person), ({ asked }) => asked), {
          concurrency: AT_ONCE,
        }),
      );
  }),
);

const PhotosEdge = HttpApiBuilder.group(
  CutoverApi,
  'photos',
  Effect.fnUntraced(function* (handlers) {
    const bucket = yield* Cloudflare.R2.ReadWriteBucket(PhotosBucket);
    return handlers.handle('missing', ({ payload: { keys } }) =>
      Effect.filter(keys, (key) => bucket.head(key).pipe(Effect.orDie, Effect.map((found) => found === null)), {
        concurrency: AT_ONCE,
      }),
    );
  }),
);

/** Whoever the owner names, in place of a session: the request was already found to be the owner's. */
const Named = Layer.succeed(Session, (effect, { headers }) =>
  Option.match(HttpHeaders.get(headers, PERSON_HEADER), {
    onNone: () => Effect.fail(Unauthorized.make()),
    onSome: (person) => Effect.provideService(effect, CurrentPerson, { personId: PersonId.make(person) }),
  }),
);

/** The owner's script reads every journal, one after the other. */
const Unhurried = Layer.succeed(Throttle, (effect) => effect);

const JournalReads = Effect.gen(function* () {
  const { importSecret } = yield* Settings;
  const { fetch } = yield* CutoverJournal;
  return HttpRouter.add(
    '*',
    `${JOURNAL_PATH}/*`,
    Effect.gen(function* () {
      const owner = yield* isOwner(importSecret);
      return owner ? yield* fetch : HttpServerResponse.empty({ status: 401 });
    }),
  );
}).pipe(Layer.unwrap, Layer.provide([Named, Unhurried]));

/** A batch of days, each with the foods of its meals. */
const Large = Layer.succeed(HttpServerRequest.MaxBodySize, ByteSize.mebibytes(32));

/** All that is served while production's data moves, beside the health check. */
export const CutoverEdge = Settings.pipe(
  Effect.map(({ importSecret }) =>
    CutoverApi.pipe(
      HttpApiBuilder.layer,
      Layer.provide([TablesEdge, JournalEdge, PhotosEdge]),
      Layer.provide([ownerOnly(importSecret), Large]),
      Layer.merge(JournalReads),
    ),
  ),
  Layer.unwrap,
  Layer.provide([Http.Platform, Cloudflare.R2.ReadWriteBucketBinding, Digest.layerWebCrypto, RuntimeContext.phantom]),
);
