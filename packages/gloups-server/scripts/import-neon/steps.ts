import type { PersonHistory } from '@gloups/domain/Import/import-events';
import { Array as Arr, Config, Console, DateTime, Effect, Order, pipe, Result, String as Str } from 'effect';
import { COPIED, type Copied, PAGE, type Row } from '../../src/Cutover/CutoverApi.ts';
import { type CopiedRows, copiedRows, digestRows } from './copied-rows.ts';
import { rehearsal, remoteApi } from './door.ts';
import { checkPerson, movePerson } from './move.ts';
import { peopleOf, type PersonToMove } from './people.ts';
import { READ, readSource, type Source } from './source.ts';
import { ImportStopped } from './stopped.ts';

/** How many people move at once. Each is a few requests at a time. */
const PEOPLE_AT_ONCE = 4;
const ROWS_AT_ONCE = 50;
const KEYS_AT_ONCE = 100;

export interface Target {
  /** Where the new API answers. */
  readonly api: string;
  /** A rehearsal has a bucket of its own, with no photo in it. */
  readonly withoutPhotos: boolean;
}

/** As wide as a person's id. */
const say = (name: string, words: string) => Console.log(`${Str.padEnd(name, 38)}${words}`);
const short = (digest: string) => Str.slice(0, 12)(digest);
const many = (count: number, one: string, more = `${one}s`) => `${count} ${count === 1 ? one : more}`;

const stopOn = (problems: readonly string[], outcome: string) =>
  problems.length === 0
    ? Effect.void
    : Effect.forEach(problems, (problem) => Console.log(`- ${problem}`), { concurrency: 1, discard: true }).pipe(
        Effect.andThen(Effect.fail(ImportStopped.make({ message: `${many(problems.length, 'problem')}. ${outcome}` }))),
      );

interface Movable {
  readonly person: PersonToMove;
  readonly histories: readonly PersonHistory[];
}

/** Everyone who can move, and what stops the others. */
function sorted(source: Source): { readonly movable: readonly Movable[]; readonly problems: readonly string[] } {
  const people = peopleOf(source);
  const movable = Arr.flatMap(people, (person) =>
    Result.match(person.histories, { onFailure: () => [], onSuccess: (histories) => [{ person, histories }] }),
  );
  // Every preview has a database of its own, with the same name and nobody in it.
  const nobody = people.length === 0 ? ['users is empty: this is not the database people use'] : [];
  const wrong = Arr.flatMap(people, ({ email, histories, id }) => [
    ...(email === null ? [`users ${id} has no email address: nobody can sign in to it, and it cannot move`] : []),
    ...Result.match(histories, {
      onSuccess: () => [],
      onFailure: (rows) => Arr.map(rows, (row) => `${row.table} ${row.id} of ${id} does not fit the new journal`),
    }),
  ]);
  return { movable, problems: [...nobody, ...wrong] };
}

const eventsIn = (histories: readonly PersonHistory[]) =>
  Arr.reduce(histories, 0, (sum, { events }) => sum + events.length);

/** Reads the old database and rehearses the whole move in this process. Nothing is sent anywhere. */
export const rehearsed = Effect.fn('rehearsed')(function* () {
  const source = yield* readSource();
  for (const { passedOver, rows, table } of copiedRows(source)) {
    const digest = yield* digestRows(rows);
    const left = passedOver === 0 ? '' : `, ${passedOver} left behind: the old server could not read them either`;
    yield* say(table, `${many(rows.length, 'row')}, ${short(digest)}${left}`);
  }
  yield* say('entry', `${many(source.catalogue, 'product')} in the old catalogue. The new one is loaded from its file`);

  const { movable, problems } = sorted(source);
  const differ = yield* Effect.forEach(
    movable,
    Effect.fnUntraced(function* ({ histories, person }) {
      const door = yield* rehearsal(person);
      yield* movePerson({ door, person, histories });
      const wrong = yield* checkPerson({ door, person, histories });
      yield* say(person.id, `${many(histories.length, 'history', 'histories')}, ${many(eventsIn(histories), 'event')}`);
      return wrong;
    }, Effect.scoped),
    { concurrency: 1 },
  );
  yield* stopOn([...problems, ...Arr.flatten(differ)], 'Settle each in the old database, then run this again. Nothing was written.');
  yield* Console.log(`Everything fits: ${many(movable.length, 'person', 'people')} can move. Nothing was written.`);
});

const newApi = Effect.fnUntraced(function* ({ api: origin }: Target) {
  const secret = yield* Config.Redacted('GLOUPS_IMPORT_SECRET');
  const remote = yield* remoteApi({ origin, secret });
  // The first answer says whether anyone is there to import.
  yield* remote.api.photos.missing({ payload: { keys: [] } }).pipe(
    Effect.catchTags({
      OwnerRefused: () =>
        Effect.fail(ImportStopped.make({ message: `${origin} refused GLOUPS_IMPORT_SECRET. It is not the one it was deployed with.` })),
      HttpClientError: ({ response }) =>
        Effect.fail(
          ImportStopped.make({
            message:
              response === undefined
                ? `${origin} did not answer.`
                : `${origin} answered ${response.status}: it is not importing. Deploy it with GLOUPS_CUTOVER=importing, and wait a minute.`,
          }),
        ),
    }),
  );
  return remote;
});

type Api = Effect.Success<ReturnType<typeof newApi>>['api'];

/** Every row the new database holds of a table. */
const rowsKept = Effect.fnUntraced(function* (api: Api, table: Copied) {
  const kept: Row[] = [];
  let after = '';
  while (true) {
    const page = yield* api.tables.read({ params: { table }, query: { after } });
    kept.push(...page);
    const last = page.at(-1);
    if (last === undefined || page.length < PAGE) return kept;
    after = String(last[COPIED[table]]);
  }
});

/** Copies everything. Run again, it writes only what is not there yet. */
export const applied = Effect.fn('applied')(function* (target: Target) {
  const source = yield* readSource();
  const { movable, problems } = sorted(source);
  yield* stopOn(problems, 'Nothing was written.');
  const { api, doorOf } = yield* newApi(target);

  let wrote = 0;
  for (const { rows, table } of copiedRows(source)) {
    const batches = yield* Effect.forEach(
      Arr.chunksOf(rows, ROWS_AT_ONCE),
      (some) => api.tables.write({ params: { table }, payload: { rows: some } }),
      { concurrency: 1 },
    );
    const written = Arr.reduce(batches, 0, (sum, batch) => sum + batch.written);
    wrote += written;
    yield* say(table, `${written} written of ${many(rows.length, 'row')}`);
  }

  const refused = yield* Effect.forEach(
    movable,
    Effect.fnUntraced(function* ({ histories, person }) {
      const door = yield* doorOf(person.id);
      const brought = yield* movePerson({ door, person, histories });
      const written = Arr.filter(brought, ({ outcome }) => outcome._tag === 'Kept' && outcome.written).length;
      yield* say(person.id, `${written} written of ${many(histories.length, 'history', 'histories')}`);
      return { written, wrong: Arr.filter(brought, ({ outcome }) => outcome._tag !== 'Kept') };
    }, Effect.scoped),
    { concurrency: PEOPLE_AT_ONCE },
  );
  wrote += Arr.reduce(refused, 0, (sum, { written }) => sum + written);
  yield* Console.log(`${wrote} written.`);
  yield* stopOn(
    Arr.flatMap(refused, ({ wrong }) => Arr.map(wrong, ({ history }) => `${history.aggregate} ${history.id} was refused`)),
    'The rest is in. Run --verify, which says what differs.',
  );
});

/** Holds a table of the new database against the old one. */
const tableProblems = Effect.fnUntraced(function* (api: Api, { rows, table }: CopiedRows) {
  const kept = yield* rowsKept(api, table);
  // Better Auth adds the API's own address here when it first answers an agent.
  const names = new Set(Arr.map(rows, (row) => row[COPIED[table]]));
  const held = table === 'oauthResource' ? Arr.filter(kept, (row) => names.has(row[COPIED[table]])) : kept;
  const [was, is] = yield* Effect.all([digestRows(rows), digestRows(held)], { concurrency: 'unbounded' });
  yield* say(table, `${held.length} of ${many(rows.length, 'row')}, ${short(is)} ${was === is ? 'same' : 'DIFFERENT'}`);
  return was === is ? [] : [`${table} differs: ${rows.length} rows in the old database, ${held.length} in the new one`];
});

/** Proves the copy, and writes nothing. */
export const checked = Effect.fn('checked')(function* (target: Target) {
  const source = yield* readSource();
  const { movable, problems } = sorted(source);
  const { api, doorOf } = yield* newApi(target);

  const tables = yield* Effect.forEach(copiedRows(source), (one) => tableProblems(api, one), { concurrency: 1 });
  const people = yield* Effect.forEach(
    movable,
    Effect.fnUntraced(function* ({ histories, person }) {
      const door = yield* doorOf(person.id);
      const wrong = yield* checkPerson({ door, person, histories });
      yield* say(
        person.id,
        `${many(histories.length, 'history', 'histories')} and the export, ${wrong.length === 0 ? 'same' : 'DIFFERENT'}`,
      );
      return wrong;
    }, Effect.scoped),
    { concurrency: PEOPLE_AT_ONCE },
  );

  const keys = Arr.map(source.rows.mealPhoto, ({ key }) => String(key));
  const missing = target.withoutPhotos
    ? []
    : yield* Effect.forEach(
        Arr.chunksOf(Arr.sort(keys, Order.String), KEYS_AT_ONCE),
        (some) => api.photos.missing({ payload: { keys: some } }),
        { concurrency: 1 },
      ).pipe(Effect.map(Arr.flatten));
  yield* say('photos', target.withoutPhotos ? 'not looked for' : `${keys.length - missing.length} of ${keys.length} are in the bucket`);

  yield* stopOn(
    [
      ...problems,
      ...Arr.flatten(tables),
      ...Arr.flatten(people),
      ...Arr.map(missing, (key) => `photo ${key} is not in the bucket`),
    ],
    'Do not open the new server.',
  );
  yield* Console.log('Everything is the same.');
});

/** What lets someone in, or an assistant. What came of another goes first. */
const LETS_IN = ['oauthAccessToken', 'oauthRefreshToken', 'oauthConsent', 'session'] as const;

const deleteFrom = (table: string, ids: readonly unknown[]) =>
  `DELETE FROM ${table} WHERE id IN (${Arr.join(Arr.map(ids, (id) => `'${Str.replaceAll(String(id), "'", "''")}'`), ', ')});`;

/**
 * What going back must not bring back, as statements for the old database. The
 * people who asked the new server to forget them: each one's own journal is
 * asked, since an account that is only missing proves nothing, and erasing it
 * would lose it for good. And the sign-ins and the permissions of assistants
 * that are over there: losing one of those costs a sign-in at most.
 */
export const erased = Effect.fn('erased')(function* (target: Target) {
  const source = yield* readSource();
  const { api } = yield* newApi(target);
  const people = Arr.map(peopleOf(source), ({ id }) => id);
  const gone = yield* Effect.forEach(
    Arr.chunksOf(people, KEYS_AT_ONCE),
    (some) => api.journal.erased({ payload: { people: some } }),
    { concurrency: 1 },
  ).pipe(Effect.map(Arr.flatten));
  const over = yield* Effect.forEach(
    LETS_IN,
    Effect.fnUntraced(function* (table) {
      const rows = yield* rowsKept(api, table);
      const kept = new Set(Arr.map(rows, ({ id }) => id));
      const ids = pipe(source.rows[table], Arr.map(({ id }) => String(id)), Arr.filter((id) => !kept.has(id)));
      return { ids, name: READ[table] };
    }),
    { concurrency: 1 },
  );
  const ended = Arr.reduce(over, 0, (sum, { ids }) => sum + ids.length);

  const now = yield* DateTime.now;
  yield* Console.log(`-- ${DateTime.formatIso(now)}: ${gone.length} of ${many(people.length, 'person', 'people')} asked the new server to forget them.`);
  yield* Console.log(`-- ${many(ended, 'sign-in or permission of an assistant', 'sign-ins and permissions of assistants')} ended there.`);
  if (gone.length + ended === 0) return yield* Console.log('-- Nothing has to be erased in the old database.');
  const statements = Arr.filter([{ ids: gone, name: READ.user }, ...over], ({ ids }) => ids.length > 0);
  for (const { ids, name } of statements) yield* Console.log(deleteFrom(name, ids));
});
