import * as Domain from '@alchemy.run/domain';
import { NotYours } from '@gloups/domain/NotYours.rejection';
import { isPersonId, mustOwn, ownedView } from '@gloups/domain/owned';
import { PersonId } from '@gloups/domain/Person.id';
import { Session } from '@gloups/domain/Session.middleware';
import { Array as Arr, Effect, Layer, Schema } from 'effect';

/*
 * The smallest model that has all the parts telemetry comes from: a command, a
 * view, and a policy whose outside call fails with what the person wrote.
 */

const Note = { text: Schema.String, kg: Schema.Finite };

export class NoteAdded extends Domain.Event('NoteAdded', Note) {}

export class AddNote extends Domain.Command('AddNote', {
  middleware: [Session],
  input: { person: PersonId, ...Note },
  events: [NoteAdded],
  rejects: [NotYours],
}) {}

export class Diary extends Domain.Aggregate('Diary', {
  id: PersonId,
  state: Schema.Struct({ notes: Schema.Int }),
  initial: { notes: 0 },
  commands: [AddNote],
  keyOf: (command) => command.person,
  decide: {
    AddNote: Effect.fn(function* (_, { text, kg }, { id }) {
      yield* mustOwn(id, isPersonId);
      return [NoteAdded.make({ text, kg })];
    }),
  },
  evolve: { NoteAdded: ({ notes }) => ({ notes: notes + 1 }) },
}) {}

export class Notes extends Domain.View('Notes', {
  from: [Diary],
  key: Diary,
  middleware: [Session],
  rejects: [NotYours],
  state: Schema.Struct({ texts: Schema.Array(Schema.String) }),
  initial: { texts: [] },
  evolve: { NoteAdded: ({ texts }, { text }) => ({ texts: Arr.append(texts, text) }) },
}) {}

export const Printer = Domain.ExternalSystem('Printer', { print: { args: { text: Schema.String } } });

export class Printing extends Domain.Policy('Printing', { from: Diary, on: [NoteAdded] }) {}

const PrintingLive = Printing.toLayer(
  Effect.gen(function* () {
    const printer = yield* Printer;
    return ({ event }) => printer.print({ text: event.text });
  }),
);

/** Quotes what it was sent, as a real one might. */
const PrinterLive = Printer.toLayer(
  Effect.succeed({ print: ({ text }) => Effect.die(new Error(`no paper for ${text}`)) }),
);

export class Probe extends Domain.Model('Probe', { aggregates: [Diary], views: [Notes], policies: [Printing] }) {}

export const ProbeHandlers = Layer.mergeAll(Notes.toLayer(ownedView(isPersonId)), PrintingLive).pipe(
  Layer.provide(PrinterLive),
);

export class ProbeApi extends Domain.Api('ProbeApi', { model: Probe, commands: ['AddNote'], views: ['Notes'] }) {}
