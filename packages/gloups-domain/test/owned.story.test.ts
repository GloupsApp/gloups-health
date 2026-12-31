import * as Domain from '@alchemy.run/domain';
import { Story } from '@alchemy.run/domain/Story';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Schema from 'effect/Schema';

import { CurrentPerson } from '../src/CurrentPerson.context.ts';
import { NotYours } from '../src/NotYours.rejection.ts';
import { isPersonId, mustOwn, ownedView, personOf } from '../src/owned.ts';
import { PersonId } from '../src/Person.id.ts';
import { Session } from '../src/Session.middleware.ts';

const NoteId = Schema.String.pipe(Schema.brand('NoteId'));
const isNoteId = (id: string) => /^[^.]+\.\d+$/.test(id);

class Written extends Domain.Event('Written', { text: Schema.String }) {}

class Write extends Domain.Command('Write', {
  middleware: [Session],
  input: { note: NoteId, text: Schema.String },
  events: [Written],
  rejects: [NotYours],
}) {}

class Note extends Domain.Aggregate('Note', {
  id: NoteId,
  state: Schema.Struct({ text: Schema.String }),
  initial: { text: '' },
  commands: [Write],
  keyOf: (command) => command.note,
  decide: {
    Write: Effect.fn(function* (_, command) {
      yield* mustOwn(command.note, isNoteId);
      return [Written.make({ text: command.text })];
    }),
  },
  evolve: { Written: (_, event) => ({ text: event.text }) },
}) {}

const reading = { middleware: [Session], rejects: [NotYours], state: Schema.Struct({ text: Schema.String }) } as const;

class NoteSheet extends Domain.View('NoteSheet', {
  from: [Note],
  key: Note,
  ...reading,
  initial: { text: '' },
  evolve: { Written: (_, event) => ({ text: event.text }) },
}) {}

/** The last thing a person wrote, keyed by the person and not by an aggregate. */
class Latest extends Domain.View('Latest', {
  from: [Note],
  key: PersonId,
  keyOf: { Written: ({ source }) => personOf(source.id) },
  ...reading,
  initial: { text: '' },
  evolve: { Written: (_, event) => ({ text: event.text }) },
}) {}

class Notes extends Domain.Model('Notes', { aggregates: [Note], views: [NoteSheet, Latest] }) {}

const handlers = Layer.mergeAll(NoteSheet.toLayer(ownedView(isNoteId)), Latest.toLayer(ownedView(isPersonId)));
const story = Story.make(Notes, { layer: handlers });
const sam = PersonId.make('sam');
const as = (person: string) => Effect.provideService(CurrentPerson, { personId: PersonId.make(person) });

class NotesApi extends Domain.Api('NotesApi', {
  model: Notes,
  commands: ['Write'],
  views: ['NoteSheet', 'Latest'],
}) {}

/** The Api as this person reaches it. */
const signedIn = (person: string) =>
  NotesApi.clientInProcess.pipe(Effect.provideService(Session, as(person)));

const refusedTo = (person: string, id: string, isId: (id: string) => boolean) =>
  mustOwn(id, isId).pipe(as(person), Effect.flip);

describe('personOf', () => {
  it('reads the person off any id, up to its first dot', () => {
    expect(personOf('sam')).toBe('sam');
    expect(personOf('sam.2026-09-10')).toBe('sam');
    expect(personOf('sam.run.2')).toBe('sam');
  });
});

describe('mustOwn', () => {
  it.effect("lets a person through on an id that starts with theirs, and nobody else's", () =>
    Effect.gen(function* () {
      yield* mustOwn('sam.1', isNoteId).pipe(as('sam'));
      const refusals = yield* Effect.all(
        [refusedTo('alex', 'sam.1', isNoteId), refusedTo('sa', 'sam.1', isNoteId), refusedTo('sam', '', isPersonId)],
        { concurrency: 1 },
      );
      expect(refusals).toEqual([NotYours.make(), NotYours.make(), NotYours.make()]);
    }),
  );

  it.effect('refuses an id nothing in the model would write, even their own', () =>
    Effect.gen(function* () {
      const refusals = yield* Effect.all(
        [refusedTo('sam', 'sam.one', isNoteId), refusedTo('sam', 'sam.1', isPersonId)],
        { concurrency: 1 },
      );
      expect(refusals).toEqual([NotYours.make(), NotYours.make()]);
    }),
  );
});

describe('an owned model', () => {
  const note = NoteId.make('sam.1');

  it.effect('takes a command from the owner and refuses it from anyone else', () =>
    story(
      Story.provide(CurrentPerson, { personId: sam }),
      Story.when(Write.make({ note, text: 'hello' })),
      Story.then(Note.ref(note), Written.make({ text: 'hello' })),
      Story.when(Write.make({ note: NoteId.make('sam.x'), text: 'lost' })),
      Story.rejected(NotYours.make()),
      Story.provide(CurrentPerson, { personId: PersonId.make('alex') }),
      Story.when(Write.make({ note, text: 'hello' })),
      Story.rejected(NotYours.make()),
    ),
  );

  it.live('shows a view to its owner alone, whichever way the view is keyed', () =>
    Effect.gen(function* () {
      const asSam = yield* signedIn('sam');
      const { stream, version } = yield* asSam.Write({ note, text: 'hello' });
      const written = { atLeast: { stream, version } };
      const seen = yield* Effect.all(
        [asSam.NoteSheet.get(note, written), asSam.Latest.get(sam, written)],
        { concurrency: 1 },
      );
      expect(seen).toEqual([{ text: 'hello' }, { text: 'hello' }]);

      const asAlex = yield* signedIn('alex');
      const refusals = yield* Effect.all(
        [asAlex.NoteSheet.get(note).pipe(Effect.flip), asAlex.Latest.get(sam).pipe(Effect.flip)],
        { concurrency: 1 },
      );
      expect(refusals).toEqual([NotYours.make(), NotYours.make()]);
    }).pipe(Effect.scoped, Effect.provide(Notes.layer(handlers).pipe(Layer.provide(Domain.InMemory)))),
  );
});
