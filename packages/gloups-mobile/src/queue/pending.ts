export interface PendingEntry {
  id: string;
  /** When it was logged, which is when it was eaten, not when it gets sent. */
  createdAt: string;
  kind: "text" | "photo" | "post";
  /**
   * The sentence for a text entry, the photo file for a photo one, the JSON
   * body for a post one.
   */
  payload: string;
  /** Where a post entry goes: a meal written by hand, repeated, or scanned. */
  path?: string;
  /** What travelled with a photo: a caption, and what the sensor measured. */
  note?: string;
  depth?: { distanceCm: number; frameWidthCm: number };
  /** Server failures only: a network that is away is not the entry's fault. */
  attempts: number;
}

export interface QueueStore {
  read: () => Promise<PendingEntry[]>;
  write: (entries: PendingEntry[]) => Promise<void>;
  /** Frees what an entry kept beside the list, once it leaves it. */
  release: (entry: PendingEntry) => Promise<void>;
}

/** Each sender resolves with the server's answer, which carries the meal made. */
export interface Sender {
  sendText: (entry: PendingEntry) => Promise<unknown>;
  sendPhoto: (entry: PendingEntry) => Promise<unknown>;
  sendPost: (entry: PendingEntry) => Promise<unknown>;
}

/** A server that keeps failing on one entry: past this, it is given up. */
const MAX_ATTEMPTS = 5;

/** A meal a week old is no longer worth landing in a day long closed. */
const EXPIRY_MS = 7 * 24 * 60 * 60 * 1000;

export interface DroppedEntry {
  id: string;
  kind: PendingEntry["kind"];
  createdAt: string;
  reason: "refused" | "expired";
}

/**
 * Every read-modify-write of the queue goes through here, one at a time: a
 * photo queued while a replay runs must not be erased by the replay's write.
 */
let chain: Promise<unknown> = Promise.resolve();

function serial<T>(operation: () => Promise<T>): Promise<T> {
  const run = chain.then(operation, operation);
  chain = run.catch(() => {});

  return run;
}

export function makeEntry(
  kind: PendingEntry["kind"],
  payload: string,
  now: Date = new Date(),
  extra: Partial<Pick<PendingEntry, "id" | "note" | "depth" | "path">> = {}
): PendingEntry {
  return {
    id: `${now.getTime()}-${Math.random().toString(36).slice(2, 8)}`,
    createdAt: now.toISOString(),
    kind,
    payload,
    ...extra,
    attempts: 0,
  };
}

/** What is still waiting, for a screen that has not flushed anything yet. */
export function pending(store: QueueStore): Promise<number> {
  return serial(async () => (await store.read()).length);
}

/** Throws away one entry the person no longer wants to send; the oldest without an id. */
export function forget(store: QueueStore, id?: string): Promise<number> {
  return serial(async () => {
    const entries = await store.read();

    const gone =
      id === undefined ? entries[0] : entries.find((entry) => entry.id === id);

    if (gone === undefined) {
      return entries.length;
    }
    const left = entries.filter((entry) => entry !== gone);
    await store.write(left);
    await store.release(gone);

    return left.length;
  });
}

export function enqueue(
  store: QueueStore,
  entry: PendingEntry
): Promise<number> {
  return serial(async () => {
    const entries = await store.read();

    // A replay of the same name is the same meal: queued once is enough.
    if (entries.some((one) => one.id === entry.id)) {
      return entries.length;
    }
    await store.write([...entries, entry]);

    return entries.length + 1;
  });
}

/** Removes every entry, files included: nothing of the old account is sent. */
export function clear(store: QueueStore): Promise<void> {
  return serial(async () => {
    const entries = await store.read();
    await store.write([]);

    for (const entry of entries) {
      await store.release(entry);
    }
  });
}

export interface FlushResult {
  sent: number;
  kept: number;
  dropped: DroppedEntry[];
  /** The answers of what landed, in the order sent. */
  answers: unknown[];
}

type Verdict = "sent" | "drop" | "retry" | "wait" | "halt";

function verdictOf(error: unknown): Exclude<Verdict, "sent"> {
  const message = error instanceof Error ? error.message : "";
  const status = Number(message.replace("api_error_", ""));

  // No answer, a session that could not be had, a quota spent, a server asking
  // for calm: the next entries would meet the same, so the replay stops there.
  if (
    !Number.isFinite(status) ||
    status === 401 ||
    status === 403 ||
    status === 429
  ) {
    return "halt";
  }
  // A request refused for what it is fails the same every time.
  if (status >= 400 && status < 500) {
    return "drop";
  }
  // Out of service, and saying so, or a deploy in progress: nothing is wrong
  // with this entry, so no attempt is spent and it waits for its week. The
  // next entries may not need what is out, so the replay goes on.
  if (status === 502 || status === 503 || status === 504) {
    return "wait";
  }
  return "retry";
}

/**
 * Replays the queue oldest first. The sends run outside the lock, so logging
 * stays instant during a long replay; the result is merged back by id, so an
 * entry queued or forgotten meanwhile keeps its fate.
 */
export async function flush(
  store: QueueStore,
  sender: Sender,
  now: Date = new Date()
): Promise<FlushResult> {
  const entries = await serial(() => store.read());
  const outcome = new Map<string, Verdict>();
  const dropped: DroppedEntry[] = [];
  const answers: unknown[] = [];

  for (const entry of entries) {
    if (now.getTime() - Date.parse(entry.createdAt) > EXPIRY_MS) {
      outcome.set(entry.id, "drop");
      dropped.push({
        createdAt: entry.createdAt,
        id: entry.id,
        kind: entry.kind,
        reason: "expired",
      });
      continue;
    }

    try {
      const send =
        entry.kind === "text"
          ? sender.sendText
          : entry.kind === "photo"
            ? sender.sendPhoto
            : sender.sendPost;

      answers.push(await send(entry));
      outcome.set(entry.id, "sent");
    } catch (error) {
      let verdict = verdictOf(error);

      if (verdict === "retry" && entry.attempts + 1 >= MAX_ATTEMPTS) {
        verdict = "drop";
      }
      outcome.set(entry.id, verdict);

      if (verdict === "drop") {
        dropped.push({
          createdAt: entry.createdAt,
          id: entry.id,
          kind: entry.kind,
          reason: "refused",
        });
      }

      if (verdict === "halt") {
        break;
      }
    }
  }

  return serial(async () => {
    const kept: PendingEntry[] = [];
    const gone: PendingEntry[] = [];
    let retried = false;

    for (const entry of await store.read()) {
      const verdict = outcome.get(entry.id);

      if (verdict === "sent" || verdict === "drop") {
        gone.push(entry);
      } else if (verdict === "retry") {
        kept.push({ ...entry, attempts: entry.attempts + 1 });
        retried = true;
      } else {
        kept.push(entry);
      }
    }

    if (gone.length > 0 || retried) {
      await store.write(kept);
    }
    for (const entry of gone) {
      await store.release(entry);
    }

    return { answers, dropped, kept: kept.length, sent: answers.length };
  });
}
