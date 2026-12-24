import type { PersonId } from '@gloups/domain/Person.id';
import * as Layer from 'effect/Layer';
import * as Query from 'effect/ui/Query';

import { GloupsUI } from './GloupsUI.ts';
import { OutboxLive } from './Outbox.ts';
import {
  SavedBodyLive,
  SavedCookingLive,
  SavedDayLive,
  SavedFavoritesLive,
  SavedHabitsLive,
  SavedMeLive,
  SavedMonthLive,
  SavedShoppingLive,
} from './saved.ts';
import { personStore, savedQueries } from './storage.ts';
import { KeepLive, WaitingLive } from './waiting.ts';

/**
 * What the app keeps and sends for one person, over the phone's storage, files
 * and network, and over the `nativeConnection` of their session. It belongs to
 * that person and that session: provide it under a key made of both, so that
 * another sign-in starts from nothing, and let it close before their storage is
 * erased, because it writes as it closes.
 */
export function keptFor(person: PersonId) {
  return Layer.mergeAll(
    SavedDayLive,
    SavedBodyLive,
    SavedMeLive,
    SavedShoppingLive,
    SavedFavoritesLive,
    SavedCookingLive,
    SavedHabitsLive,
    SavedMonthLive,
    WaitingLive,
    KeepLive,
  ).pipe(
    Layer.provideMerge(Layer.merge(GloupsUI.layer, OutboxLive)),
    Layer.provideMerge(Query.layer().pipe(Layer.provide(savedQueries))),
    Layer.provide(personStore(person)),
  );
}
