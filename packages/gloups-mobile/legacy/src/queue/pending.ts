import { inTurn } from "@/lib/in-turn";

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
export interface Sender<Answer> {
  sendText: (entry: PendingEntry) => Promise<Answer>;
  sendPhoto: (entry: PendingEntry) => Promise<Answer>;
  sendPost: (entry: PendingEntry) => Promise<Answer>;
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

const serial = <T>(operation: () => Promise<T>): Promise<T> => {
  const run = chain.then(operation, operation);
  chain = run.catch(() => {
    // The caller hears of the failure through run; the next operation still runs.
  });

  return run;
};

export const makeEntry = (
  kind: PendingEntry["kind"],
  payload: string,
  now: Date = new Date(),
  extra: Partial<Pick<PendingEntry, "id" | "note" | "depth" | "path">> = {}
): PendingEntry => ({
  createdAt: now.toISOString(),
  id: `${now.getTime()}-${Math.random().toString(36).slice(2, 8)}`,
  kind,
  payload,
  ...extra,
  attempts: 0,
});

/** What is still waiting, for a screen that has not flushed anything yet. */
export const pending = (store: QueueStore): Promise<number> =>
  serial(async () => {
    const entries = await store.read();

    return entries.length;
  });

/** Throws away one entry the person no longer wants to send; the oldest without an id. */
export const forget = (store: QueueStore, id?: string): Promise<number> =>
  serial(async () => {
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

export const enqueue = (
  store: QueueStore,
  entry: PendingEntry
): Promise<number> =>
  serial(async () => {
    const entries = await store.read();

    // A replay of the same name is the same meal: queued once is enough.
    if (entries.some((one) => one.id === entry.id)) {
      return entries.length;
    }

    await store.write([...entries, entry]);

    return entries.length + 1;
  });

/** Removes every entry, files included: nothing of the old account is sent. */
export const clear = (store: QueueStore): Promise<void> =>
  serial(async () => {
    const entries = await store.read();

    await store.write([]);
    await inTurn(entries, (entry) => store.release(entry));
  });

export interface FlushResult<Answer> {
  sent: number;
  kept: number;
  dropped: DroppedEntry[];
  /** The answers of what landed, in the order sent. */
  answers: Answer[];
}

type Verdict = "sent" | "drop" | "retry" | "wait" | "halt";

/** What a failed send's message says to do with its entry. */
const verdictOf = (message: string): Exclude<Verdict, "sent"> => {
  // No answer, a session that could not be had, a quota spent, a server asking
  // for calm: the next entries would meet the same, so the replay stops there.
  if (
    message === "network_error" ||
    message === "signed_out" ||
    message === "api_error_401" ||
    message === "api_error_403" ||
    message === "api_error_429"
  ) {
    return "halt";
  }

  // Failed on the phone, before the server saw it: a photo file gone, a body
  // past reading. It fails the same every time, and must not hold the rest back.
  if (!message.startsWith("api_error_")) {
    return "drop";
  }

  const status = Number(message.slice("api_error_".length));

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
};

const senderFor = <Answer>(
  entry: PendingEntry,
  sender: Sender<Answer>
): ((entry: PendingEntry) => Promise<Answer>) => {
  if (entry.kind === "text") {
    return sender.sendText;
  }

  if (entry.kind === "photo") {
    return sender.sendPhoto;
  }

  return sender.sendPost;
};

/** What one replay learns as it goes, entry by entry. */
interface Replay<Answer> {
  readonly sender: Sender<Answer>;
  readonly now: Date;
  readonly outcome: Map<string, Verdict>;
  readonly dropped: DroppedEntry[];
  readonly answers: Answer[];
}

/** Sends one entry and notes its fate; "halt" means the entries after it wait. */
const replayOne = async <Answer>(
  entry: PendingEntry,
  replay: Replay<Answer>
): Promise<Verdict> => {
  if (replay.now.getTime() - Date.parse(entry.createdAt) > EXPIRY_MS) {
    replay.outcome.set(entry.id, "drop");
    replay.dropped.push({
      createdAt: entry.createdAt,
      id: entry.id,
      kind: entry.kind,
      reason: "expired",
    });

    return "drop";
  }

  try {
    const send = senderFor(entry, replay.sender);

    replay.answers.push(await send(entry));
    replay.outcome.set(entry.id, "sent");

    return "sent";
  } catch (error) {
    let verdict = verdictOf(error instanceof Error ? error.message : "");

    if (verdict === "retry" && entry.attempts + 1 >= MAX_ATTEMPTS) {
      verdict = "drop";
    }

    replay.outcome.set(entry.id, verdict);

    if (verdict === "drop") {
      replay.dropped.push({
        createdAt: entry.createdAt,
        id: entry.id,
        kind: entry.kind,
        reason: "refused",
      });
    }

    return verdict;
  }
};

/** Replays the entries in order, one at a time, up to the first that halts. */
const replayFrom = async <Answer>(
  entries: readonly PendingEntry[],
  replay: Replay<Answer>
): Promise<void> => {
  if (entries.length === 0) {
    return;
  }

  const [first, ...rest] = entries;

  if ((await replayOne(first, replay)) === "halt") {
    return;
  }

  await replayFrom(rest, replay);
};

/**
 * Replays the queue oldest first. The sends run outside the lock, so logging
 * stays instant during a long replay; the result is merged back by id, so an
 * entry queued or forgotten meanwhile keeps its fate.
 */
export const flush = async <Answer>(
  store: QueueStore,
  sender: Sender<Answer>,
  now: Date = new Date()
): Promise<FlushResult<Answer>> => {
  const entries = await serial(() => store.read());
  const outcome = new Map<string, Verdict>();
  const dropped: DroppedEntry[] = [];
  const answers: Answer[] = [];

  await replayFrom(entries, { answers, dropped, now, outcome, sender });

  return serial(async () => {
    const kept: PendingEntry[] = [];
    const gone: PendingEntry[] = [];
    const current = await store.read();
    let retried = false;

    for (const entry of current) {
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

    await inTurn(gone, (entry) => store.release(entry));

    return { answers, dropped, kept: kept.length, sent: answers.length };
  });
};
