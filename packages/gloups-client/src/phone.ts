import type { PersonId } from '@gloups/domain/Person.id';
import * as Layer from 'effect/Layer';
import * as Query from 'effect/ui/Query';

import { type Connection, nativeConnection } from './connection.ts';
import { GloupsUI } from './GloupsUI.ts';
import { Outbox } from './Outbox.ts';
import { SavedBody, SavedDay, SavedMe } from './saved.ts';
import { personStore, savedQueries } from './storage.ts';
import { Keep, Waiting } from './waiting.ts';

/**
 * All the app reads and writes for whoever is signed in, over the phone's
 * storage, files and network. It belongs to one person and one session: provide
 * it under a key made of both, so that another sign-in starts from nothing, and
 * let it close before their storage is erased, because it writes as it closes.
 */
export const signedIn = ({ person, ...connection }: Connection & { readonly person: PersonId }) => {
  const store = personStore(person);
  return Layer.mergeAll(SavedDay.layer, SavedBody.layer, SavedMe.layer, Waiting.layer, Keep.layer).pipe(
    Layer.provideMerge(Layer.merge(GloupsUI.layer, Outbox.layer)),
    Layer.provideMerge(nativeConnection(connection)),
    Layer.provideMerge(Query.layer().pipe(Layer.provide(savedQueries))),
    Layer.provide(store),
  );
};
