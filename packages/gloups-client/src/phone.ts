import type { PersonId } from '@gloups/domain/Person.id';
import * as Layer from 'effect/Layer';
import * as Query from 'effect/ui/Query';

import { GloupsUI } from './GloupsUI.ts';
import { Outbox } from './Outbox.ts';
import { SavedBody, SavedCooking, SavedDay, SavedFavorites, SavedHabits, SavedMe, SavedShopping } from './saved.ts';
import { personStore, savedQueries } from './storage.ts';
import { Keep, Waiting } from './waiting.ts';

/**
 * What the app keeps and sends for one person, over the phone's storage, files
 * and network, and over the `nativeConnection` of their session. It belongs to
 * that person and that session: provide it under a key made of both, so that
 * another sign-in starts from nothing, and let it close before their storage is
 * erased, because it writes as it closes.
 */
export function keptFor(person: PersonId) {
  return Layer.mergeAll(
    SavedDay.layer,
    SavedBody.layer,
    SavedMe.layer,
    SavedShopping.layer,
    SavedFavorites.layer,
    SavedCooking.layer,
    SavedHabits.layer,
    Waiting.layer,
    Keep.layer,
  ).pipe(
    Layer.provideMerge(Layer.merge(GloupsUI.layer, Outbox.layer)),
    Layer.provideMerge(Query.layer().pipe(Layer.provide(savedQueries))),
    Layer.provide(personStore(person)),
  );
}
