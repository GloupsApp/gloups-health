import { expect, it } from "@effect/vitest";
import { PersonId } from "@gloups/domain/Person.id";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Redacted from "effect/Redacted";

import * as SecureStore from "../../src/native/services/SecureStore.ts";
import {
  KeptSession,
  KeptSessionLive,
} from "../../src/session/services/KeptSession.ts";
import { answers } from "../sync/journal.ts";

const session = {
  email: "ada@example.test",
  person: PersonId.make("ada"),
  token: Redacted.make("ada.signature"),
};

/** One launch of the app over a keychain that outlives it. */
const launched = (keychain: Map<string, string>) =>
  KeptSessionLive.pipe(Layer.provide(SecureStore.layerTest(keychain)));

const read = (keychain: Map<string, string>) =>
  KeptSession.use((kept) => kept.read).pipe(Effect.provide(launched(keychain)));

it.effect("finds nobody on a phone that never signed in", () =>
  read(new Map()).pipe(answers(null))
);

it.effect("keeps the session from one launch to the next", () => {
  const keychain = new Map<string, string>();

  return Effect.gen(function* () {
    yield* KeptSession.use(({ write }) => write(session)).pipe(
      Effect.provide(launched(keychain))
    );

    yield* read(keychain).pipe(answers(session));
  });
});

it.effect(
  "reads what the builds before this one kept, and they read it",
  () => {
    const kept =
      '{"email":"ada@example.test","token":"ada.signature","userId":"ada"}';
    const keychain = new Map([["gloups.session", kept]]);

    return Effect.gen(function* () {
      yield* read(keychain).pipe(answers(session));

      yield* KeptSession.use(({ write }) => write(session)).pipe(
        Effect.provide(launched(keychain))
      );

      expect(keychain.get("gloups.session")).toBe(kept);
    });
  }
);

const stored = (json: string) => read(new Map([["gloups.session", json]]));

it.effect("reads one with no address, and a damaged one as nobody", () =>
  Effect.gen(function* () {
    yield* stored('{"token":"t","userId":"ada"}').pipe(
      Effect.map((found) => found?.email),
      answers("")
    );
    yield* stored("{not json").pipe(answers(null));
    yield* stored("null").pipe(answers(null));
  })
);

it.effect("forgets it, and what the first builds left", () => {
  const keychain = new Map([["gloups.refreshToken", "old"]]);

  return Effect.gen(function* () {
    const kept = yield* KeptSession;
    yield* kept.write(session);
    yield* kept.forget;

    expect([...keychain]).toStrictEqual([]);
  }).pipe(Effect.provide(launched(keychain)));
});
