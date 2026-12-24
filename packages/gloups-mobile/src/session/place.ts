import type { SavedBody, SavedMe } from "@gloups/client/saved";
import * as Option from "effect/Option";
import * as Predicate from "effect/Predicate";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import type * as Query from "effect/ui/Query";

import { CONSENT_VERSION } from "#sync/consent";

interface Sheets {
  readonly body: Query.Result<typeof SavedBody>;
  readonly me: Query.Result<typeof SavedMe>;
}

/** The server knows this session no more. */
const isRefused = <A, E extends { readonly _tag: string }>(
  result: AsyncResult.AsyncResult<A, E>
): boolean =>
  result.pipe(AsyncResult.error, Option.exists(Predicate.isTagged("Denied")));

/** What the server says now, and not what was saved before. */
const isFresh = <A, E>(result: AsyncResult.AsyncResult<A, E>): boolean =>
  AsyncResult.isSuccess(result) && !result.waiting;

/** What they agreed to, and when. */
export const consentOf = (me: Sheets["me"]) =>
  me.pipe(
    AsyncResult.value,
    Option.flatMap(({ state }) => state),
    Option.flatMapNullishOr(({ consent }) => consent)
  );

/** Whether they ever said who they are, so there is a journal to go back to. */
export const hasProfile = (body: Sheets["body"]): boolean =>
  body.pipe(
    AsyncResult.value,
    Option.flatMap(({ state }) => state),
    Option.exists(({ profile }) => profile !== null)
  );

/**
 * Where someone who is signed in belongs: `consent` until they agreed to what
 * is kept of them, in the words of today, and said who they are. Every figure
 * would be a default otherwise. Null while the phone cannot tell.
 */
export const placeOf = ({
  body,
  me,
}: Sheets): "consent" | "home" | "refused" | null => {
  if (isRefused(body) || isRefused(me)) {
    return "refused";
  }

  const hasAgreed = me.pipe(
    consentOf,
    Option.exists(({ version }) => version === CONSENT_VERSION)
  );

  if (hasAgreed && hasProfile(body)) {
    return "home";
  }

  // What was saved may be older than what they did on another phone.
  return isFresh(body) && isFresh(me) ? "consent" : null;
};
