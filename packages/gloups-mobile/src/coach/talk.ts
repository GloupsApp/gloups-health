// What the page of the coach remembers besides the conversation itself, and
// how it follows it.
import type { ThreadTurn } from "@gloups/domain/Coach/Conversation.view";
import { TurnId } from "@gloups/domain/Coach/Turn.id";
import { Instant } from "@gloups/domain/rules/calendar";
import * as Arr from "effect/Array";
import * as Duration from "effect/Duration";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { PhoneTime } from "#sync/clock";

import { Refused } from "./AskTurn.ts";
import { Errand } from "./errands.ts";
import { isPlateRead, isUnanswered } from "./thread.ts";

export const Talk = Schema.Struct({
  /** Null until the clock is read. */
  moment: Schema.NullOr(PhoneTime),
  draft: Schema.String,
  /** The question on its way, shown before the conversation has it. */
  asking: Schema.NullOr(
    Schema.Struct({
      at: Instant,
      /** The conversation was cleared meanwhile, so it must go too. */
      cleared: Schema.Boolean,
      /** The server took it. */
      sent: Schema.Boolean,
      text: Schema.String,
      /** Null until it has a name. */
      turn: Schema.NullOr(TurnId),
    })
  ),
  /** A question that got no answer. Its words went back in the field. */
  failed: Schema.NullOr(
    Schema.Struct({
      reason: Schema.Literals([...Refused.fields.reason.literals, "usedUp"]),
      text: Schema.String,
      /** Its name when the server may have it all the same: asked again under it, it counts once. */
      turn: Schema.NullOr(TurnId),
    })
  ),
  /** The turn being answered. */
  open: Schema.NullOr(TurnId),
  /** The last turn that ended, and was told of. */
  settled: Schema.NullOr(TurnId),
  /** The turns cleared here. The server forgets them a moment later. */
  hidden: Schema.Array(TurnId),
  /** The plates on their way to the journal. */
  noting: Schema.Array(
    Schema.Struct({
      /** The server took it, and the conversation is about to say so. */
      taken: Schema.Boolean,
      turn: TurnId,
    })
  ),
  /** The plates being read as meals. */
  reading: Schema.Array(TurnId),
  errands: Schema.Array(Errand),
});
export type Talk = typeof Talk.Type;

export const newTalk = (draft: string): Talk => ({
  asking: null,
  draft,
  errands: [],
  failed: null,
  hidden: [],
  moment: null,
  noting: [],
  open: null,
  reading: [],
  settled: null,
});

const has = (turns: readonly ThreadTurn[], id: TurnId | null) =>
  Arr.some(turns, (turn) => turn.id === id);

/**
 * How long a question that failed while nobody looked is given back to whoever
 * opens the page. Later, it would be news each time of something long over.
 */
const RECENT_MS = Duration.toMillis("10 minutes");

interface Heard {
  /** The conversation as the server tells it, latest first. */
  readonly turns: readonly ThreadTurn[];
}

/** What is left of the conversation once cleared, oldest first. */
export const shownTurns = ({
  hidden,
  turns,
}: Pick<Talk, "hidden"> & Heard): ThreadTurn[] =>
  Arr.reverse(Arr.filter(turns, ({ id }) => !Arr.contains(hidden, id)));

export const isBusy = ({ asking, open }: Pick<Talk, "asking" | "open">) =>
  asking !== null || open !== null;

/** The coach reads nothing shorter. */
const MIN_LENGTH = 2;
/** Nor longer. */
export const MAX_LENGTH = 500;

/** Whether the words in the field can be sent now. */
export const canAsk = (
  talk: Pick<Talk, "asking" | "draft" | "moment" | "open">
): boolean =>
  !isBusy(talk) &&
  talk.moment !== null &&
  Str.trim(talk.draft).length >= MIN_LENGTH;

/** The words in the field are on their way, or null when they cannot be sent now. Asked again unchanged after a doubtful failure, it keeps its name. */
export const asks = (talk: Talk): Talk | null => {
  const { draft, failed, moment } = talk;

  if (moment === null || !canAsk(talk)) {
    return null;
  }

  const text = Str.trim(draft);

  return {
    ...talk,
    asking: {
      at: moment.now,
      cleared: false,
      sent: false,
      text,
      turn: failed?.text === text ? failed.turn : null,
    },
    draft: "",
    failed: null,
  };
};

/**
 * The question was not taken: its words go back in the field. One that is in
 * the conversation was taken all the same, and only the reply was lost.
 */
export const refused = ({
  reason,
  talk,
  turns,
}: Heard & {
  readonly talk: Talk;
  readonly reason: (typeof Refused.Type)["reason"];
}): Talk => {
  const { asking } = talk;

  return asking === null || asking.cleared || has(turns, asking.turn)
    ? { ...talk, asking: null }
    : {
        ...talk,
        asking: null,
        draft: asking.text,
        failed: { reason, text: asking.text, turn: asking.turn },
      };
};

/** The question is in the conversation, or its failure was no failure. */
const landed = (talk: Talk, turns: readonly ThreadTurn[]): Talk => {
  const { asking, draft, failed } = talk;
  const isThere =
    failed !== null && failed.turn !== null && has(turns, failed.turn);

  return {
    ...talk,
    asking: asking?.sent === true && has(turns, asking.turn) ? null : asking,
    draft: isThere && draft === failed.text ? "" : draft,
    failed: isThere ? null : failed,
  };
};

/** Hears how the latest turn ended, once. */
const ended = (
  talk: Talk,
  { latest, now }: { readonly latest: ThreadTurn; readonly now: number }
): { readonly talk: Talk; readonly said: string | null } => {
  const isWatched = latest.id === talk.open || latest.id === talk.asking?.turn;
  const settled = { ...talk, settled: latest.id };

  if (latest.status === "failed" && isUnanswered(latest)) {
    const isRecent = now - latest.askedAt < RECENT_MS;

    // Found on the way in, it does not take the place of other words.
    return {
      said: null,
      talk:
        isWatched || (isRecent && Str.trim(talk.draft) === "")
          ? {
              ...settled,
              draft: latest.question,
              failed: {
                reason: latest.code === "ai_used_up" ? "usedUp" : "error",
                text: latest.question,
                turn: null,
              },
            }
          : settled,
    };
  }

  return {
    said: isWatched && latest.text !== "" ? latest.text : null,
    talk: settled,
  };
};

/**
 * The conversation changed. `said` is an answer that has just ended, for a
 * screen reader, and `unread` tells of a plate that made no meal.
 */
export const hears = ({
  talk: before,
  turns,
}: Heard & { readonly talk: Talk }) => {
  const shown = shownTurns({ hidden: before.hidden, turns });
  const last = Arr.last(shown);
  const { moment } = before;
  const { said, talk } = last.pipe(
    Option.filter(
      ({ id, status }) => status !== "open" && id !== before.settled
    ),
    Option.match({
      onNone: () => ({ said: null, talk: before }),
      onSome: (latest) =>
        // How long ago it was, only the clock can say: it is read at once.
        moment === null
          ? { said: null, talk: before }
          : ended(before, { latest, now: moment.now }),
    })
  );

  return {
    said,
    talk: {
      ...landed(talk, turns),
      noting: Arr.filter(talk.noting, ({ taken }) => !taken),
      open: last.pipe(
        Option.filter(({ status }) => status === "open"),
        Option.map(({ id }) => id),
        Option.getOrNull
      ),
      reading: Arr.map(Arr.filter(shown, isPlateRead), ({ id }) => id),
    },
    unread: Arr.some(
      shown,
      ({ id, plate }) =>
        plate?.mealId === null && Arr.contains(before.reading, id)
    ),
  };
};

/** Empties the conversation at once: one that lingers reads as a button that did nothing. */
export const clears = ({
  talk,
  turns,
}: Heard & { readonly talk: Talk }): Talk => {
  const { asking } = talk;
  const isAsking = asking !== null && !asking.sent;

  return {
    ...talk,
    // Not taken yet, it could still come after the clearing.
    asking: isAsking ? { ...asking, cleared: true } : null,
    failed: null,
    hidden: Arr.dedupe([
      ...talk.hidden,
      ...Arr.map(turns, ({ id }) => id),
      ...(asking === null || asking.turn === null ? [] : [asking.turn]),
    ]),
    noting: [],
    open: null,
    reading: [],
  };
};
