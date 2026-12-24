import * as Effect from "effect/Effect";
import * as KeyValueStore from "effect/persistence/KeyValueStore";
import * as Router from "effect/ui/Router";

import { OfflineCatalogue } from "#catalogue/services/OfflineCatalogue";
import { SHOTS } from "#meals/shots";
import { Files } from "#native/services/Files";
import { HealthStore } from "#native/services/HealthStore";
import { Purchases } from "#native/services/Purchases";
import { SignInSheets } from "#native/services/SignInSheets";
import { clearPhone } from "#sync/leaving";

import { expo } from "../../../app.json";
import { AppRoute } from "../../routes.ts";
import { KeptSession, type PhoneSession } from "./KeptSession.ts";
import { OpenJournal } from "./OpenJournal.ts";

/**
 * Written once the server has erased the account, and gone with the other keys
 * at the end: an app closed half way finds it, and finishes.
 */
const ERASED_KEY = "gloups.erased";

/**
 * The folder of the cache a journal is exported to. An app closed under the
 * share sheet leaves it there, for whoever empties the phone.
 */
export const EXPORTS = "export";

/**
 * Where the camera, the picker and what makes a photo smaller leave their
 * files, and where Android and iOS keep the photos they have shown.
 */
const LEFT_BEHIND = [
  EXPORTS,
  SHOTS,
  "Camera",
  "DepthCamera",
  "ImagePicker",
  "ImageManipulator",
  "image_cache",
  expo.ios.bundleIdentifier,
];

const forgetCached = Effect.gen(function* () {
  const files = yield* Files;
  const cache = yield* files.cache;

  yield* Effect.forEach(
    LEFT_BEHIND,
    (folder) => Effect.ignore(files.remove(`${cache}${folder}/`)),
    { concurrency: 1, discard: true }
  );
});

/** Forgets every screen there was, and starts from `route`. */
export const startFrom = Effect.fnUntraced(function* (route: AppRoute) {
  const router = yield* Router.Router;

  for (let { index } = router.location(); index > 0; index -= 1) {
    yield* router.back;
  }

  yield* router.replace(route);
});

/** One step that fails, or hangs, must not keep the others from the phone. */
const bestEffort = <A, E, R>(step: Effect.Effect<A, E, R>) =>
  step.pipe(Effect.timeout("20 seconds"), Effect.ignoreCause);

/**
 * Takes all that the last account had off this phone, then hands it to `next`,
 * or to nobody. Whoever comes next starts clean, even after an app that was
 * closed half way: a phone with no session goes through here as it starts.
 */
export const changeHands = Effect.fn("changeHands")(function* ({
  erased,
  next,
}: {
  /** Whether the account is gone from the server too. */
  readonly erased: boolean;
  readonly next: PhoneSession | null;
}) {
  const catalogue = yield* OfflineCatalogue;
  const health = yield* HealthStore;
  const kept = yield* KeptSession;
  const journal = yield* OpenJournal;
  const purchases = yield* Purchases;
  const sheets = yield* SignInSheets;
  const store = yield* KeyValueStore.KeyValueStore;

  if (erased) {
    yield* bestEffort(store.set(ERASED_KEY, "true"));
  }

  yield* kept.forget.pipe(Effect.retry({ times: 2 }), bestEffort);
  yield* bestEffort(journal.closed);

  const wasErased = yield* store
    .get(ERASED_KEY)
    .pipe(Effect.orElseSucceed(() => undefined));

  // Signing out is not erasing: the meals in Health are the person's own.
  if (erased || wasErased !== undefined) {
    yield* bestEffort(health.forgetAllMeals);
    yield* bestEffort(catalogue.remove);
  }

  yield* bestEffort(purchases.signOut);
  yield* bestEffort(sheets.forgetGoogle);
  yield* bestEffort(forgetCached);
  yield* bestEffort(clearPhone);

  if (next !== null) {
    yield* kept.write(next).pipe(Effect.retry({ times: 2 }), bestEffort);
  }

  yield* startFrom(next === null ? AppRoute.Welcome() : AppRoute.Tabs());
});
