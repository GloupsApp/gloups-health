import * as Domain from '@alchemy.run/domain';
import { ConnectedAgent, SignedIn } from '@gloups/contracts';
import { NotYours } from '@gloups/domain/NotYours.rejection';
import { PersonId } from '@gloups/domain/Person.id';
import { Session } from '@gloups/domain/Session.middleware';
import { isPersonId, mustOwn, ownedView } from '@gloups/domain/owned';
import { Effect, Schema } from 'effect';
import { HttpApi, HttpApiEndpoint, HttpApiGroup } from 'effect/http-api';

/* The least a signed-in person can write and follow, behind the real `Session`. */

export class Jotted extends Domain.Event('Jotted', { text: Schema.String }) {}

export class Jot extends Domain.Command('Jot', {
  middleware: [Session],
  input: { person: PersonId, text: Schema.String },
  events: [Jotted],
  rejects: [NotYours],
}) {}

export class Notebook extends Domain.Aggregate('Notebook', {
  id: PersonId,
  state: Schema.Struct({}),
  initial: {},
  commands: [Jot],
  keyOf: ({ person }) => person,
  decide: {
    Jot: Effect.fn(function* (_, { person, text }) {
      yield* mustOwn(person, isPersonId);
      return [Jotted.make({ text })];
    }),
  },
  evolve: { Jotted: (state) => state },
}) {}

export class Notes extends Domain.View('Notes', {
  from: [Notebook],
  key: Notebook,
  middleware: [Session],
  rejects: [NotYours],
  state: Schema.Struct({ texts: Schema.Array(Schema.String) }),
  initial: { texts: [] },
  evolve: { Jotted: ({ texts }, { text }) => ({ texts: [...texts, text] }) },
}) {}

export const NotesLive = Notes.toLayer(ownedView(isPersonId));

export class Journal extends Domain.Model('IdentityProbe', { aggregates: [Notebook], views: [Notes] }) {}

export class JournalApi extends Domain.Api('JournalApi', { model: Journal, commands: ['Jot'], views: ['Notes'] }) {}

/** An endpoint beside the domain's, behind the real `SignedIn`. */
const whoami = HttpApiGroup.make('whoami')
  .add(HttpApiEndpoint.get('read', '/api/whoami', { success: Schema.Struct({ personId: Schema.String }) }))
  .add(HttpApiEndpoint.post('write', '/api/whoami', { success: Schema.Struct({ personId: Schema.String }) }))
  .middleware(SignedIn);

/** What only the Worker can see: its database, and what it told Apple and Google. */
const probe = HttpApiGroup.make('probe')
  .add(
    HttpApiEndpoint.post('sql', '/probe/sql', {
      payload: Schema.Struct({ sql: Schema.String, values: Schema.Array(Schema.Unknown) }),
      success: Schema.Struct({ rows: Schema.Array(Schema.Record(Schema.String, Schema.Unknown)), failure: Schema.String }),
    }),
  )
  .add(
    HttpApiEndpoint.get('account', '/probe/account/:person', {
      params: { person: PersonId },
      success: Schema.Struct({
        email: Schema.NullOr(Schema.String),
        exists: Schema.Boolean,
        signInWays: Schema.Array(Schema.String),
      }),
    }),
  )
  .add(HttpApiEndpoint.delete('removeAccount', '/probe/account/:person', { params: { person: PersonId } }))
  .add(
    HttpApiEndpoint.get('grant', '/probe/grant/:token', {
      params: { token: Schema.String },
      success: Schema.NullOr(
        Schema.Struct({ personId: PersonId, clientId: Schema.String, scopes: Schema.Array(Schema.String) }),
      ),
    }),
  )
  .add(
    HttpApiEndpoint.get('agents', '/probe/agents/:person', {
      params: { person: PersonId },
      success: Schema.Array(ConnectedAgent),
    }),
  )
  .add(
    HttpApiEndpoint.delete('disconnect', '/probe/agents/:person/:clientId', {
      params: { person: PersonId, clientId: Schema.String },
      success: Schema.Boolean,
    }),
  )
  .add(HttpApiEndpoint.get('exchanged', '/probe/exchanged', { success: Schema.Array(Schema.String) }));

export class ProbeApi extends HttpApi.make('identity-probe').add(whoami).add(probe) {}
