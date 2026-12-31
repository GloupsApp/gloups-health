// What the writes of the outbox are to the person who made them.
import type { Entry } from "@gloups/client/Outbox";
import { madeBy, namesOf } from "@gloups/client/Write";
import * as Arr from "effect/Array";
import * as Str from "effect/String";

type Written = Pick<Entry, "commandId" | "draft">;

/** Whether it brings a meal: an edit of one that is there does not. */
export const bringsMeal = (entry: Written): boolean =>
  Arr.some(madeBy(entry), Str.startsWith("meal/"));

/**
 * Whether the person did it, and not the app beside them: Health is read
 * again, the phone says which clock it shows, and the use of a favorite only
 * says which come first.
 */
export const isTheirs = ({
  draft: {
    write: { _tag },
  },
}: Written): boolean =>
  !Arr.contains(["SyncHealth", "SetTimeZone", "UseFavorite"], _tag);

/**
 * Without what was done to something another of them brings: a dinner that was
 * planned, bought for and eaten is one thing to its cook, and not three.
 */
export const roots = <A extends Written>(
  entries: readonly A[]
): readonly A[] => {
  const made = Arr.flatMap(entries, madeBy);

  return Arr.filter(entries, (entry) =>
    Arr.isReadonlyArrayEmpty(
      Arr.intersection(
        Arr.difference(namesOf(entry.draft.write), madeBy(entry)),
        made
      )
    )
  );
};
