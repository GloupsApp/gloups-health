import { PASSWORD_MIN_LENGTH } from "@gloups/contracts";
import { Option, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";

/** Why the API said no, as a code the page turns into words. */
export const AuthRefusedSchema = Schema.TaggedStruct("AuthRefused", {
  code: Schema.String,
});

export type AuthRefused = typeof AuthRefusedSchema.Type;

export const authRefused = (code: string): AuthRefused => ({
  _tag: "AuthRefused",
  code,
});

/** Better Auth's refusals, in the person's words. Anything unlisted gets the general one. */
const MESSAGES = new Map<string, string>([
  ["HTTP_429", "Too many tries. Wait a minute, then try again."],
  ["INVALID_EMAIL", "Check the email address."],
  ["INVALID_EMAIL_OR_PASSWORD", "That email and password do not match."],
  ["SIGNED_OUT", "Sign in to see the assistants you connected."],
  [
    "NETWORK",
    "Gloups could not be reached. Check your connection and try again.",
  ],
  ["PASSWORD_TOO_SHORT", `Use at least ${PASSWORD_MIN_LENGTH} characters.`],
  [
    "USER_ALREADY_EXISTS",
    "An account already uses this email. Sign in instead.",
  ],
  [
    "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL",
    "An account already uses this email. Sign in instead.",
  ],
]);

export const messageFor = (code: string) =>
  MESSAGES.get(code) ?? "Something went wrong. Try again.";

/** The refusal code of a query result that failed, or null while it has not. */
export const failureCode = (
  result: AsyncResult.AsyncResult<unknown, { readonly code: string }>
) => {
  if (!AsyncResult.isFailure(result)) {
    return null;
  }

  const error = AsyncResult.error(result);

  return Option.isSome(error) ? error.value.code : "UNKNOWN";
};
