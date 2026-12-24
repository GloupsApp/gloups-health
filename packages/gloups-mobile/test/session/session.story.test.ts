import { expect, it } from "@effect/vitest";
import { PersonId } from "@gloups/domain/Person.id";
import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";
import { Story } from "effect/ui/testing";

import { ChangeHands, ReadSession } from "../../src/session/commands.ts";
import {
  Session,
  SessionMessage,
} from "../../src/session/components/Session.ts";

const sessionOf = (name: string) => ({
  email: `${name}@example.test`,
  person: PersonId.make(name),
  token: Redacted.make(`${name}.signature`),
});
const ada = sessionOf("ada");
const sam = sessionOf("sam");

const refused = SessionMessage.Left({ why: "refused" });

const signedIn = Story.make(Session, {
  initial: { locked: false, session: sam },
});

it.effect("empties a phone nobody is signed in on before it shows", () =>
  Effect.gen(function* () {
    const story = yield* Story.make(Session, {
      initial: { locked: false, session: null },
    });
    story.expectExact(ChangeHands.make({ erased: false, next: null }));
    expect(story.model).toStrictEqual({ _tag: "Changing", next: null });
    story.resolve(ChangeHands, undefined);
    expect(story.model).toStrictEqual({ _tag: "SignedOut" });
  })
);

it.effect(
  "is told once that the session ended, however many were refused",
  () =>
    Effect.gen(function* () {
      const story = yield* signedIn;
      story
        .send(refused)
        .keepPending(ChangeHands)
        .send(refused)
        .expectExact(ChangeHands.make({ erased: false, next: null }))
        .resolve(ChangeHands, undefined)
        .send(refused);
      expect(story.model).toStrictEqual({ _tag: "SignedOut" });
    })
);

it.effect("takes a session that ends as it is erased for an erased one", () =>
  Effect.gen(function* () {
    const story = yield* signedIn;
    story
      .send(SessionMessage.AskedToErase())
      .send(refused)
      .expectExact(ChangeHands.make({ erased: true, next: null }))
      .resolve(ChangeHands, undefined);
  })
);

it.effect("takes a refusal that follows a lost answer for an erasure", () =>
  Effect.gen(function* () {
    const story = yield* signedIn;
    story
      .send(SessionMessage.AskedToErase())
      .send(SessionMessage.EraseFailed({ why: "network" }))
      .send(refused)
      .expectExact(ChangeHands.make({ erased: true, next: null }))
      .resolve(ChangeHands, undefined);
  })
);

it.effect("keeps Health of an account the server would not erase", () =>
  Effect.gen(function* () {
    const story = yield* signedIn;
    story
      .send(SessionMessage.AskedToErase())
      .send(SessionMessage.EraseFailed({ why: "server" }))
      .send(refused)
      .expectExact(ChangeHands.make({ erased: false, next: null }))
      .resolve(ChangeHands, undefined);
  })
);

it.effect("keeps Health of whoever gave up erasing and only signs out", () =>
  Effect.gen(function* () {
    const story = yield* signedIn;
    story
      .send(SessionMessage.AskedToErase())
      .send(SessionMessage.Left({ why: "signedOut" }))
      .expectExact(ChangeHands.make({ erased: false, next: null }))
      .resolve(ChangeHands, undefined);
  })
);

it.effect("hands the phone from one person to the next", () =>
  Effect.gen(function* () {
    const story = yield* signedIn;
    story
      .send(SessionMessage.Opened({ session: ada }))
      .expectExact(ChangeHands.make({ erased: false, next: ada }))
      .resolve(ChangeHands, undefined);
    expect(story.model).toMatchObject({ isNew: true, session: ada });
  })
);

it.effect("waits for a locked phone, and erases nothing meanwhile", () =>
  Effect.gen(function* () {
    const story = yield* Story.make(Session, {
      initial: { locked: true, session: null },
    });
    story
      .send(SessionMessage.Retried())
      .resolve(ReadSession, { locked: true, session: null });
    expect(story.model).toStrictEqual({ _tag: "Locked" });

    story
      .send(SessionMessage.Retried())
      .resolve(ReadSession, { locked: false, session: sam });
    expect(story.model).toMatchObject({ isNew: false, session: sam });
  })
);
