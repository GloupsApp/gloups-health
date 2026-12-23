import { enqueue, flush, forget, makeEntry } from "./pending";
import type { PendingEntry, QueueStore, Sender } from "./pending";

const memoryStore = (
  initial: PendingEntry[] = []
): QueueStore & { entries: PendingEntry[]; released: string[] } => {
  const released: string[] = [];
  const state = { entries: [...initial], released };

  return {
    get entries() {
      return state.entries;
    },
    read: () => Promise.resolve(state.entries),
    release: (entry) => {
      state.released.push(entry.id);

      return Promise.resolve();
    },
    get released() {
      return state.released;
    },
    write: (entries) => {
      state.entries = entries;

      return Promise.resolve();
    },
  };
};

const textEntry = (payload: string, attempts = 0): PendingEntry => ({
  ...makeEntry("text", payload),
  attempts,
});

/** What the fake server answers: a meal named after the entry, or nothing. */
type Answer = { meal: string } | null;

const nothing = (): Promise<Answer> => Promise.resolve(null);

const sender = (overrides: Partial<Sender<Answer>> = {}): Sender<Answer> => ({
  sendPhoto: nothing,
  sendPost: nothing,
  sendText: nothing,
  ...overrides,
});

const failing = (message: string) => (): Promise<Answer> =>
  Promise.reject(new Error(message));

/** Replays the same store several times over, one replay after the other. */
const flushRounds = async (
  store: QueueStore,
  message: string,
  rounds: number
): Promise<void> => {
  if (rounds === 0) {
    return;
  }

  await flush(store, sender({ sendText: failing(message) }));
  await flushRounds(store, message, rounds - 1);
};

describe("enqueue", () => {
  it("keeps entries in the order they were made", async () => {
    const store = memoryStore();
    await enqueue(store, textEntry("une pomme"));
    await enqueue(store, textEntry("un café"));

    expect(store.entries.map((entry) => entry.payload)).toEqual([
      "une pomme",
      "un café",
    ]);
  });

  it("keeps one entry per name", async () => {
    const store = memoryStore();
    const entry = textEntry("une pomme");
    await enqueue(store, entry);
    await enqueue(store, { ...entry });

    expect(store.entries).toHaveLength(1);
  });
});

describe("flush", () => {
  it("sends everything and empties the queue when the network is back", async () => {
    const store = memoryStore([textEntry("une pomme"), textEntry("un café")]);
    const seen: string[] = [];

    const result = await flush(
      store,
      sender({
        sendText: (entry) => {
          seen.push(entry.payload);

          return Promise.resolve({ meal: entry.payload });
        },
      })
    );

    expect(result).toEqual({
      answers: [{ meal: "une pomme" }, { meal: "un café" }],
      dropped: [],
      kept: 0,
      sent: 2,
    });
    expect(seen).toEqual(["une pomme", "un café"]);
    expect(store.entries).toHaveLength(0);
  });

  it("stops at a network that answers nothing, without counting it against the entry", async () => {
    const store = memoryStore([
      textEntry("une pomme"),
      textEntry("un café"),
      textEntry("un thé"),
    ]);

    let calls = 0;

    const result = await flush(
      store,
      sender({
        sendText: () => {
          calls += 1;

          if (calls === 2) {
            return Promise.reject(new Error("network_error"));
          }

          return nothing();
        },
      })
    );

    expect(calls).toBe(2);
    expect(result.sent).toBe(1);
    expect(store.entries).toHaveLength(2);
    expect(store.entries[0].attempts).toBe(0);
  });

  it("drops an entry the phone itself cannot send, and goes on with the rest", async () => {
    const store = memoryStore([
      makeEntry("photo", "file:///gone.jpg"),
      makeEntry("text", "une pomme"),
    ]);

    const sendText = jest.fn(nothing);

    const result = await flush(
      store,
      sender({
        // The file was removed under the queue: reading it throws on the phone.
        sendPhoto: failing("File 'file:///gone.jpg' could not be read"),
        sendText,
      })
    );

    expect(result.dropped).toEqual([
      expect.objectContaining({ kind: "photo", reason: "refused" }),
    ]);
    expect(sendText).toHaveBeenCalledTimes(1);
    expect(store.entries).toHaveLength(0);
  });

  it("stops at a spent quota and keeps the entry for another day", async () => {
    const store = memoryStore([
      makeEntry("photo", "file:///a.jpg"),
      makeEntry("text", "une pomme"),
    ]);

    const sendText = jest.fn(nothing);

    const result = await flush(
      store,
      sender({ sendPhoto: failing("api_error_403"), sendText })
    );

    expect(result.dropped).toEqual([]);
    expect(result.kept).toBe(2);
    expect(sendText).not.toHaveBeenCalled();
  });

  it("moves past an entry the server failed on, and counts it", async () => {
    const store = memoryStore([
      textEntry("un plat maudit"),
      textEntry("un café"),
    ]);

    const seen: string[] = [];

    const result = await flush(
      store,
      sender({
        sendText: (entry) => {
          if (entry.payload === "un plat maudit") {
            return Promise.reject(new Error("api_error_500"));
          }

          seen.push(entry.payload);

          return nothing();
        },
      })
    );

    expect(seen).toEqual(["un café"]);
    expect(result.kept).toBe(1);
    expect(store.entries[0].attempts).toBe(1);
  });

  it("gives up on an entry the server keeps failing on", async () => {
    const store = memoryStore([textEntry("un plat maudit", 4)]);

    const result = await flush(
      store,
      sender({ sendText: failing("api_error_500") })
    );

    expect(result.dropped).toEqual([
      expect.objectContaining({ reason: "refused" }),
    ]);
    expect(store.entries).toHaveLength(0);
  });

  it.each(["api_error_502", "api_error_503", "api_error_504"])(
    "keeps an entry through any number of %s, without counting them",
    async (message) => {
      const store = memoryStore([textEntry("un yaourt", 4)]);

      await flushRounds(store, message, 8);

      expect(store.entries).toEqual([
        expect.objectContaining({ attempts: 4, payload: "un yaourt" }),
      ]);
    }
  );

  it("goes on past an entry that waits, so the rest still lands", async () => {
    const store = memoryStore([
      textEntry("un yaourt scanné"),
      textEntry("un café"),
    ]);

    const seen: string[] = [];

    const result = await flush(
      store,
      sender({
        sendText: (entry) => {
          if (entry.payload === "un yaourt scanné") {
            return Promise.reject(new Error("api_error_503"));
          }

          seen.push(entry.payload);

          return nothing();
        },
      })
    );

    expect(seen).toEqual(["un café"]);
    expect(result.kept).toBe(1);
  });

  it("gives up on an entry a week old, without sending it", async () => {
    const old = makeEntry(
      "text",
      "une pomme",
      new Date("2026-09-01T12:00:00.000Z")
    );

    const store = memoryStore([old]);
    const sendText = jest.fn(nothing);

    const result = await flush(
      store,
      sender({ sendText }),
      new Date("2026-09-09T12:00:00.000Z")
    );

    expect(sendText).not.toHaveBeenCalled();
    expect(result.dropped).toEqual([
      expect.objectContaining({ id: old.id, reason: "expired" }),
    ]);
    expect(store.released).toEqual([old.id]);
  });

  it("routes each kind to its sender", async () => {
    const store = memoryStore([
      makeEntry("photo", "file:///a.jpg"),
      makeEntry("post", '{"barcode":"3017620422003"}', new Date(), {
        path: "/catalog/log",
      }),
    ]);

    const seen: string[] = [];

    await flush(
      store,
      sender({
        sendPhoto: (entry) => {
          seen.push(entry.payload);

          return nothing();
        },
        sendPost: (entry) => {
          seen.push(entry.path ?? "");

          return nothing();
        },
      })
    );

    expect(seen).toEqual(["file:///a.jpg", "/catalog/log"]);
  });

  it("does nothing on an empty queue", async () => {
    expect(await flush(memoryStore(), sender())).toEqual({
      answers: [],
      dropped: [],
      kept: 0,
      sent: 0,
    });
  });

  it("keeps an entry queued while the replay was running", async () => {
    const store = memoryStore([textEntry("une pomme")]);
    const late = textEntry("un café");

    await flush(
      store,
      sender({
        sendText: async () => {
          await enqueue(store, late);

          return null;
        },
      })
    );

    expect(store.entries.map((entry) => entry.id)).toEqual([late.id]);
  });

  it("does not bring back an entry forgotten while the replay was running", async () => {
    const kept = textEntry("une pomme");
    const forgotten = textEntry("un café");
    const store = memoryStore([kept, forgotten]);

    await flush(
      store,
      sender({
        sendText: async (entry) => {
          await forget(store, forgotten.id);

          if (entry.id === kept.id) {
            throw new Error("network_error");
          }

          return null;
        },
      })
    );

    expect(store.entries.map((entry) => entry.id)).toEqual([kept.id]);
    expect(store.released).toEqual([forgotten.id]);
  });
});

describe("an entry the server refuses", () => {
  it("drops it on the first refusal and frees what it kept", async () => {
    const photo = makeEntry("photo", "file:///trop-gros.jpg");
    const store = memoryStore([photo, makeEntry("text", "une pomme")]);

    const result = await flush(
      store,
      sender({ sendPhoto: failing("api_error_413") })
    );

    expect(result.dropped).toEqual([
      expect.objectContaining({
        id: photo.id,
        kind: "photo",
        reason: "refused",
      }),
    ]);
    // The rest of the queue is not held hostage by it.
    expect(result.sent).toBe(1);
    expect(store.entries).toHaveLength(0);
    expect(store.released).toContain(photo.id);
  });

  it("keeps waiting when the server was only busy", async () => {
    const store = memoryStore([makeEntry("text", "une pomme")]);

    const result = await flush(
      store,
      sender({ sendText: failing("api_error_429") })
    );

    expect(result.dropped).toEqual([]);
    expect(result.kept).toBe(1);
  });
});
