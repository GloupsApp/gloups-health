import * as Effect from 'effect/Effect';
import { dual } from 'effect/Function';
import * as Str from 'effect/String';

import { CurrentPerson } from './CurrentPerson.context.ts';
import { NotYours } from './NotYours.rejection.ts';
import { PersonId } from './Person.id.ts';

/** A person's own id, with nothing after it. */
export function isPersonId(id: string): boolean {
  return id !== '' && !Str.includes(id, '.');
}

/**
 * Whose an id is. Every id starts with a person's, and a dot ends it: a day is
 * `<person>.<YYYY-MM-DD>`, a run `<person>.<run>`.
 */
export function personOf(id: string): PersonId {
  return PersonId.make(Str.replace(id, /\..*$/s, ''));
}

/**
 * The one rule of access, for every command and every view: a person acts on
 * the ids that start with theirs. `isId` says what a whole id looks like there,
 * so nobody can open an instance the rest of the model would never find again.
 */
export const mustOwn: {
  (isId: (id: string) => boolean): (id: string) => Effect.Effect<void, NotYours, CurrentPerson>;
  (id: string, isId: (id: string) => boolean): Effect.Effect<void, NotYours, CurrentPerson>;
} = dual(
  2,
  Effect.fn('mustOwn')(function* (id: string, isId: (id: string) => boolean) {
    const { personId } = yield* CurrentPerson;
    if (!isId(id) || personOf(id) !== personId) return yield* NotYours.make();
  }),
);

/** What a view or a stream checks before it answers: `DaySheet.toLayer(ownedView(isDayId))`. */
export function ownedView(isId: (id: string) => boolean) {
  return Effect.succeed((request: { readonly key: string | { readonly id: string } }) =>
    mustOwn(typeof request.key === 'string' ? request.key : request.key.id, isId),
  );
}
