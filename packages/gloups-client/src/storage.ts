import type { PersonId } from '@gloups/domain/Person.id';
import * as Duration from 'effect/Duration';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as KeyValueStore from 'effect/persistence/KeyValueStore';
import * as QueryPersistence from 'effect/ui/QueryPersistence';

/**
 * The part of the phone's storage that is this person's: every key is
 * `gloups.p.<person>.…`. Two people who share a phone never read each other's,
 * and signing out finds all of it.
 */
export function personStore(
  person: PersonId,
): Layer.Layer<KeyValueStore.KeyValueStore, never, KeyValueStore.KeyValueStore> {
  return Layer.effect(
    KeyValueStore.KeyValueStore,
    KeyValueStore.KeyValueStore.pipe(Effect.map(KeyValueStore.prefix(`gloups.p.${person}.`))),
  );
}

/** How long after it was shown a sheet is stored: `QueryPersistence` writes once a second. */
export const SAVED_WITHIN = Duration.seconds(2);

/** Keeps the `Saved…` queries, for whoever opens the app with no network. */
export const savedQueries = QueryPersistence.layerKvs({ prefix: 'saved', maxAge: '7 days' });
