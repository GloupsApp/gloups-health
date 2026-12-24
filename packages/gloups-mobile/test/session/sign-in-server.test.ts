import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";

import {
  SignInServer,
  type SignInTrouble,
} from "../../src/session/services/SignInServer.ts";
import { answers } from "../sync/journal.ts";
import { accepted, answering, ORIGIN, signInServer } from "./server.ts";

const ada = {
  email: " ada@example.test ",
  password: Redacted.make("synthetic-password-1"),
};

const troubleOf = <A>(
  use: (
    server: SignInServer["Service"]
  ) => Effect.Effect<A, { readonly trouble: SignInTrouble }>,
  answer: (() => Response) | null
) =>
  SignInServer.use(use).pipe(
    Effect.flip,
    Effect.map(({ trouble }) => trouble),
    Effect.provide(signInServer(answering(answer)))
  );

it.effect("answers with the signed token, not the bare one", () => {
  const server = answering(accepted);

  return Effect.gen(function* () {
    const { signUp } = yield* SignInServer;

    yield* signUp(ada).pipe(
      answers({
        email: "ada@example.test",
        person: "ada",
        token: Redacted.make("ada.signature"),
      })
    );
    expect(server.asked).toStrictEqual([
      {
        authorization: undefined,
        body: '{"email":"ada@example.test","password":"synthetic-password-1","name":""}',
        url: `${ORIGIN}/api/auth/sign-up/email`,
      },
    ]);
  }).pipe(Effect.provide(signInServer(server)));
});

it.effect("hands over Apple's token and its nonce, and Google's alone", () => {
  const server = answering(accepted);

  return Effect.gen(function* () {
    const { signInWith } = yield* SignInServer;
    yield* signInWith({ nonce: "raw", provider: "apple", token: "from-apple" });
    yield* signInWith({ provider: "google", token: "from-google" });

    expect(server.asked).toMatchObject([
      {
        body: '{"idToken":{"nonce":"raw","token":"from-apple"},"provider":"apple"}',
        url: `${ORIGIN}/api/auth/sign-in/social`,
      },
      { body: '{"idToken":{"token":"from-google"},"provider":"google"}' },
    ]);
  }).pipe(Effect.provide(signInServer(server)));
});

it.effect.each([
  [401, { code: "INVALID_EMAIL_OR_PASSWORD" }, "wrong_password"],
  [422, { code: "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL" }, "address_taken"],
  [400, { code: "PASSWORD_TOO_SHORT" }, "password_too_short"],
  [401, { code: "OAUTH_LINK_ERROR", message: "no" }, "other_sign_in"],
  [429, { statusCode: 429 }, "too_many_tries"],
  [500, { message: "Internal" }, "refused"],
  // Half a session is none.
  [200, { user: { email: "ada@example.test", id: "ada" } }, "refused"],
] as const)("names a refusal: %i %j is %s", ([status, body, trouble]) =>
  troubleOf(
    ({ signIn }) => signIn(ada),
    () => Response.json(body, { status })
  ).pipe(answers(trouble))
);

it.effect("tells a network that is away apart", () =>
  troubleOf(({ signIn }) => signIn(ada), null).pipe(answers("network"))
);

it.effect("ends the session there, or lets it expire with no network", () => {
  const server = answering();

  return Effect.gen(function* () {
    const { signOut } = yield* SignInServer;
    yield* signOut(Redacted.make("ada.signature"));
    server.answer = null;
    yield* signOut(Redacted.make("ada.signature"));

    expect(server.asked).toMatchObject([
      {
        authorization: "Bearer ada.signature",
        url: `${ORIGIN}/api/auth/sign-out`,
      },
      {},
    ]);
  }).pipe(Effect.provide(signInServer(server)));
});

it.effect("says when the account was made", () => {
  const server = answering(() =>
    Response.json({
      session: { id: "s" },
      user: { createdAt: "2026-06-01T08:00:00.000Z", id: "ada" },
    })
  );

  return Effect.gen(function* () {
    const { createdAt } = yield* SignInServer;

    yield* createdAt(Redacted.make("ada.signature")).pipe(
      answers(Date.UTC(2026, 5, 1, 8))
    );
  }).pipe(Effect.provide(signInServer(server)));
});
