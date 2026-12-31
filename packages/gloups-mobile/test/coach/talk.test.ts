import type { ThreadTurn } from "@gloups/domain/Coach/Conversation.view";
import { plateMealId, turnOf } from "@gloups/domain/Coach/Turn.id";
import { describe, expect, it } from "vitest";

import {
  asks,
  clears,
  hears,
  newTalk,
  refused,
  type Talk,
} from "../../src/coach/talk.ts";
import { isPlateRead, isUnanswered, stampsOf } from "../../src/coach/thread.ts";
import { date, now, sam } from "../sync/journal.ts";

const one = turnOf(sam, "one");
const two = turnOf(sam, "two");

const turn = (said: Partial<ThreadTurn> = {}): ThreadTurn => ({
  askedAt: now,
  code: null,
  id: one,
  meals: [],
  plate: null,
  question: "What is left?",
  status: "answered",
  text: "950.",
  ...said,
});
const failed = turn({ status: "failed", text: "" });

const moment = { date, now, zone: "UTC" };
const talk = (said: Partial<Talk> = {}): Talk => ({
  ...newTalk(""),
  moment,
  ...said,
});
const asking = {
  at: now,
  cleared: false,
  sent: false,
  text: "What is left?",
  turn: one,
};

/** The same talk once the call for the question has given up. */
const late = (talkNow: Talk, turns: readonly ThreadTurn[]) =>
  refused({ reason: "error", talk: talkNow, turns });

describe("asking", () => {
  it("takes the words out of the field, once there are enough of them", () => {
    expect(asks(talk({ draft: " Hi " }))).toMatchObject({
      asking: { text: "Hi", turn: null },
      draft: "",
    });
    expect(asks(talk({ draft: " H " }))).toBeNull();
    expect(asks(talk({ draft: "Hi", open: one }))).toBeNull();
    expect(asks(talk({ asking, draft: "Hi" }))).toBeNull();
  });

  it("sends a doubtful question again under its name, and another under its own", () => {
    const given = refused({
      reason: "error",
      talk: talk({ asking }),
      turns: [],
    });
    expect(given).toMatchObject({ asking: null, draft: "What is left?" });
    expect(asks(given)?.asking?.turn).toBe(one);
    expect(asks({ ...given, draft: "And now?" })?.asking?.turn).toBeNull();
  });

  it("forgets the failure of a question that was there after all", () => {
    const given = refused({
      reason: "error",
      talk: talk({ asking }),
      turns: [],
    });
    const heard = hears({
      talk: given,
      turns: [turn({ status: "open", text: "" })],
    });
    expect(heard.talk).toMatchObject({ draft: "", failed: null, open: one });

    const rewritten = hears({
      talk: { ...given, draft: "Something else" },
      turns: [turn()],
    });
    expect(rewritten.talk.draft).toBe("Something else");
  });
});

describe("a question whose reply is lost", () => {
  it("went through when the conversation has its answer", () => {
    const heard = hears({ talk: talk({ asking }), turns: [turn()] }).talk;
    expect(late(heard, [turn()])).toMatchObject({
      asking: null,
      draft: "",
      failed: null,
    });
  });

  it("is still given back when the answer had failed", () => {
    const heard = hears({ talk: talk({ asking }), turns: [failed] }).talk;
    expect(late(heard, [failed])).toMatchObject({
      asking: null,
      draft: "What is left?",
      failed: { turn: null },
    });
  });
});

describe("hearing how a turn ended", () => {
  it("tells of an answer the person was waiting for, once", () => {
    const heard = hears({ talk: talk({ open: one }), turns: [turn()] });
    expect(heard).toMatchObject({ said: "950.", talk: { open: null } });
    expect(hears({ talk: heard.talk, turns: [turn()] }).said).toBeNull();
    // One found on the way in is only read.
    expect(hears({ talk: talk(), turns: [turn()] }).said).toBeNull();
  });

  it("gives back a question that failed, without taking the place of other words", () => {
    const back = { draft: "What is left?", failed: { turn: null } };
    const heard = hears({ talk: talk(), turns: [failed] }).talk;
    expect(heard).toMatchObject(back);
    // Emptied by the person, the field stays empty.
    expect(
      hears({ talk: { ...heard, draft: "" }, turns: [failed] }).talk.draft
    ).toBe("");
    expect(
      hears({ talk: talk({ draft: "Hello" }), turns: [failed] }).talk
    ).toMatchObject({ draft: "Hello", failed: null });
    expect(
      hears({ talk: talk({ draft: "Hello", open: one }), turns: [failed] }).talk
    ).toMatchObject(back);
  });

  it("leaves an old failure to the past", () => {
    const old = turn({
      askedAt: now - 11 * 60_000,
      status: "failed",
      text: "",
    });
    expect(hears({ talk: talk(), turns: [old] }).talk).toMatchObject({
      draft: "",
      failed: null,
    });
    // One they were waiting for is news, however long it took.
    expect(hears({ talk: talk({ open: one }), turns: [old] }).talk.draft).toBe(
      "What is left?"
    );
    // Nobody can say how old it is before the clock is read.
    const early = hears({ talk: talk({ moment: null }), turns: [failed] }).talk;
    expect(early).toMatchObject({ draft: "", settled: null });
    expect(
      hears({ talk: { ...early, moment }, turns: [failed] }).talk.draft
    ).toBe("What is left?");
  });

  it("leaves alone a failed question that changed the journal", () => {
    const meals = [
      {
        action: "logged",
        id: "m-1",
        title: "Coffee",
        totalKcal: 90,
        undone: false,
      },
    ] as const;
    const heard = hears({
      talk: talk({ open: one }),
      turns: [turn({ meals, status: "failed", text: "" })],
    });
    expect(heard.talk).toMatchObject({ draft: "", failed: null });
    expect(isUnanswered(turn({ meals, status: "failed", text: "" }))).toBe(
      false
    );
  });
});

describe("a plate", () => {
  const plate = {
    day: null,
    items: [],
    mealId: plateMealId(one),
    proteinG: 1,
    title: "Dinner",
    totalKcal: 1,
  };
  const read = turn({ plate });

  it("is read until its meal is there, or its reading fails", () => {
    expect(isPlateRead(read)).toBe(true);
    const heard = hears({
      talk: talk({ noting: [{ taken: true, turn: one }] }),
      turns: [read],
    });
    expect(heard).toMatchObject({
      talk: { noting: [], reading: [one] },
      unread: false,
    });
    expect(
      hears({
        talk: heard.talk,
        turns: [turn({ plate: { ...plate, mealId: null } })],
      })
    ).toMatchObject({ talk: { reading: [] }, unread: true });
  });

  it("noted under another name, by an older app, is only noted", () => {
    expect(isPlateRead(turn({ plate: { ...plate, mealId: "m-1" } }))).toBe(
      false
    );
  });
});

describe("starting over", () => {
  it("hides what the server still tells, but not what comes next", () => {
    const cleared = clears({
      talk: talk({ asking, open: two }),
      turns: [turn({ id: two, status: "open" })],
    });
    expect(cleared).toMatchObject({
      asking: { cleared: true },
      hidden: [two, one],
      open: null,
    });
    expect(
      hears({ talk: cleared, turns: [turn({ id: two, status: "open" })] }).talk
        .open
    ).toBeNull();
    const three = turn({ id: turnOf(sam, "three"), status: "open" });
    expect(hears({ talk: cleared, turns: [three] }).talk.open).toBe(three.id);
  });

  it("does not wait for a question the server has already", () => {
    const sent = { ...asking, sent: true };
    expect(
      clears({ talk: talk({ asking: sent }), turns: [] }).asking
    ).toBeNull();
  });
});

/** A turn asked at this time. */
const at = (iso: string) => turn({ askedAt: Date.parse(iso) });

describe("the time over a turn", () => {
  const turns = [
    at("2026-10-12T18:52:00Z"),
    at("2026-12-20T09:05:00Z"),
    at("2026-12-20T10:05:00Z"),
    at("2026-12-20T11:06:00Z"),
    at("2026-12-21T08:00:00Z"),
  ];

  it("is written after an hour of silence, and names the day", () => {
    expect(
      stampsOf({
        hours24: false,
        language: "en",
        locale: "en-US",
        turns,
        ...moment,
      })
    ).toStrictEqual([
      expect.stringMatching(/^October 12 \d/u),
      expect.stringMatching(/^Yesterday \d/u),
      null,
      expect.stringMatching(/^Yesterday \d/u),
      expect.stringMatching(/^Today \d/u),
    ]);
    expect(
      stampsOf({
        hours24: true,
        language: "fr",
        locale: "fr-FR",
        turns,
        ...moment,
      })[0]
    ).toMatch(/^12 octobre \d+\u00A0h\u00A052$/u);
  });
});
