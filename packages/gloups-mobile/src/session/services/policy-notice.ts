import * as Alert from "@effect/ui-native/kit/Alert";
import * as Linking from "@effect/ui-native/kit/Linking";
import * as Effect from "effect/Effect";
import * as KeyValueStore from "effect/persistence/KeyValueStore";

import { PRIVACY_URL } from "#format/links";
import { t } from "#i18n/index";
import { spokenLanguage } from "#sync/language";

/** Change this with a change of the policy that people have to be told of. */
const POLICY = "2027-01";
const KEY = "gloups.policy";

/** The person has just been shown the policy of today. */
export const keepPolicyRead = Effect.flatMap(
  KeyValueStore.KeyValueStore,
  (store) => store.set(KEY, POLICY)
).pipe(Effect.ignore);

/** Tells once of a policy that changed since the person agreed to it. */
export const tellOfPolicy = Effect.gen(function* () {
  const store = yield* KeyValueStore.KeyValueStore;

  if ((yield* store.get(KEY)) === POLICY) {
    return;
  }

  const language = yield* spokenLanguage;
  const pressed = yield* Alert.alert({
    buttons: [
      { id: "read", text: t(language, "account.policy.read") },
      { id: "ok", style: "cancel", text: t(language, "common.ok") },
    ],
    message: t(language, "account.policy.body"),
    title: t(language, "account.policy.title"),
  });
  yield* keepPolicyRead;

  if (pressed === "read") {
    yield* Linking.openURL(PRIVACY_URL);
  }
}).pipe(Effect.ignore);
