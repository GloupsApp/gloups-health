import { afterAll, describe, expect, it } from "bun:test";

import {
  Array as Arr,
  Effect,
  Number as Num,
  Redacted,
  Ref,
  Stream,
} from "effect";

import { returnAddress, WebAuth } from "./web-auth.ts";

/** What the API answers, by path. */
const ANSWERS: Record<string, () => Response> = {
  "/api/auth/oauth2/consent": () =>
    Response.json({ error: "invalid_signature" }, { status: 400 }),
  "/api/auth/oauth2/public-client": () =>
    Response.json({ client_name: "Synthetic assistant", redirect_uris: [] }),
  "/api/auth/sign-in/email": () =>
    Response.json({ redirect: true, url: "https://my.gloups.app/consent" }),
  "/api/auth/sign-out": () => new Response(null, { status: 429 }),
  "/api/auth/sign-up/email": () =>
    Response.json(
      { code: "USER_ALREADY_EXISTS", message: "Taken" },
      { status: 422 }
    ),
};

const server = Bun.serve({
  fetch: ({ url }) => {
    const answer = ANSWERS[new URL(url).pathname];

    return answer?.() ?? new Response(null, { status: 404 });
  },
  hostname: "127.0.0.1",
  port: 0,
});

afterAll(() => server.stop(true));

const credentials = {
  email: "person@example.test",
  password: Redacted.make("synthetic-password"),
};

const ask = <A, E>(
  question: (auth: WebAuth["Service"]) => Effect.Effect<A, E>
) =>
  WebAuth.pipe(
    Effect.flatMap(question),
    Effect.provide(WebAuth.layerAt(server.url.origin)),
    Effect.runPromise
  );

describe("WebAuth", () => {
  it("knows when the API sends the browser on", () =>
    expect(ask((auth) => auth.signIn(credentials))).resolves.toEqual({
      leaving: true,
    }));

  it("reads only what the page shows of an agent", () =>
    expect(ask((auth) => auth.client("synthetic"))).resolves.toEqual({
      client_name: "Synthetic assistant",
    }));

  it("gives every refusal a code, wherever Better Auth put it", () =>
    expect(
      ask((auth) =>
        Effect.all(
          [
            Effect.flip(auth.createAccount(credentials)),
            Effect.flip(auth.answer(true, "meals:read")),
            Effect.flip(auth.signOut),
          ],
          { concurrency: 1 }
        ).pipe(Effect.map(Arr.map(({ code }) => code)))
      )
    ).resolves.toEqual([
      "USER_ALREADY_EXISTS",
      "invalid_signature",
      "HTTP_429",
    ]));
});

/** What `cameBack` tells of these page shows, each kept by the browser or not. */
const heard = (...shows: readonly boolean[]) =>
  Effect.gen(function* () {
    const page = new EventTarget();
    Reflect.set(globalThis, "window", page);
    yield* Effect.addFinalizer(() =>
      Effect.sync(() => Reflect.deleteProperty(globalThis, "window"))
    );
    const told = yield* Ref.make(0);
    const { cameBack } = yield* WebAuth;
    yield* cameBack.pipe(
      Stream.runForEach(() => Ref.update(told, Num.increment)),
      Effect.forkScoped({ startImmediately: true })
    );
    for (const persisted of shows) {
      page.dispatchEvent(Object.assign(new Event("pageshow"), { persisted }));
      yield* Effect.yieldNow;
    }
    yield* Effect.sleep("10 millis");

    return yield* Ref.get(told);
  }).pipe(
    Effect.scoped,
    Effect.provide(WebAuth.layerAt(server.url.origin)),
    Effect.runPromise
  );

describe("cameBack", () => {
  it("tells of a page the browser had kept, each time", () =>
    expect(heard(true, false, true)).resolves.toBe(2));

  it("does not tell of a page loaded anew", () =>
    expect(heard(false)).resolves.toBe(0));
});

const signInPage = {
  href: "https://my.gloups.app/sign-in?client_id=agent&sig=signed",
  origin: "https://my.gloups.app",
};

describe("returnAddress", () => {
  it("comes back to the assistant's connection, signed query and all", () => {
    expect(returnAddress(true, signInPage)).toBe(signInPage.href);
  });

  it("lands on the connected assistants otherwise", () => {
    expect(returnAddress(false, signInPage)).toBe(
      "https://my.gloups.app/agents"
    );
  });
});
