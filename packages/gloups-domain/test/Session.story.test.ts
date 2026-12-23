import * as Domain from '@alchemy.run/domain';
import { Story } from '@alchemy.run/domain/Story';
import { expect, expectTypeOf, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Schema from 'effect/Schema';
import * as SchemaAST from 'effect/SchemaAST';

import { CurrentPerson } from '../src/CurrentPerson.context.ts';
import { NotYours } from '../src/NotYours.rejection.ts';
import { PersonId } from '../src/Person.id.ts';
import { Session } from '../src/Session.middleware.ts';

class Opened extends Domain.Event('Opened', {}) {}

class Open extends Domain.Command('Open', {
  middleware: [Session],
  input: { person: PersonId },
  events: [Opened],
  rejects: [NotYours],
}) {}

class Drawer extends Domain.Aggregate('Drawer', {
  id: PersonId,
  state: Schema.Struct({ open: Schema.Boolean }),
  initial: { open: false },
  commands: [Open],
  keyOf: (command) => command.person,
  decide: {
    Open: Effect.fn(function* (_, command) {
      const { personId } = yield* CurrentPerson;
      return command.person === personId ? [Opened.make()] : yield* NotYours.make();
    }),
  },
  evolve: { Opened: () => ({ open: true }) },
}) {}

class Drawers extends Domain.Model('Drawers', { aggregates: [Drawer] }) {}

const story = Story.make(Drawers);
const sam = PersonId.make('sam');
const alex = PersonId.make('alex');

it.effect('a person acts on what is theirs', () =>
  story(
    Story.provide(CurrentPerson, { personId: sam }),
    Story.when(Open.make({ person: sam })),
    Story.then(Drawer.ref(sam), Opened.make()),
  ),
);

it.effect("a person is refused what is someone else's", () =>
  story(
    Story.provide(CurrentPerson, { personId: alex }),
    Story.when(Open.make({ person: sam })),
    Story.rejected(NotYours.make()),
  ),
);

it('a refusal over HTTP is 403, not a server error', () => {
  expect(SchemaAST.resolveAt<number>('httpApiStatus')(NotYours.ast)).toBe(403);
});

it("a session names a person by the domain's own id", () => {
  expectTypeOf<typeof CurrentPerson.Service>().toEqualTypeOf<{ readonly personId: PersonId }>();
});
