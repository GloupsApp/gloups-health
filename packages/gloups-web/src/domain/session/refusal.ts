import type { SignedOut, TooManyRequests } from "@gloups/contracts";
import { PASSWORD_MIN_LENGTH } from "@gloups/contracts";
import { Match, Schema } from "effect";
import type { HttpApiClientError } from "effect/http-api";

/** Why Better Auth said no, as a code the page turns into words. */
export class Refused extends Schema.TaggedError<
  Refused,
  { readonly brand: unique symbol }
>()("Refused", { code: Schema.String }) {}

/** Why an account endpoint failed, as the same kind of code. */
export const codeOf: (
  failure: HttpApiClientError.HttpApiClientError | SignedOut | TooManyRequests
) => string = Match.valueTags({
  HttpApiClientError: ({ kind }) =>
    kind === "TransportError" ? "NETWORK" : "UNKNOWN",
  SignedOut: () => "SIGNED_OUT",
  TooManyRequests: () => "HTTP_429",
});

const TAKEN = "An account already uses this email. Sign in instead.";

/** The refusals the pages have words for. Anything unlisted gets the general ones. */
const MESSAGES = new Map<string, string>([
  ["HTTP_429", "Too many tries. Wait a minute, then try again."],
  ["INVALID_EMAIL", "Check the email address."],
  ["INVALID_EMAIL_OR_PASSWORD", "That email and password do not match."],
  [
    "NETWORK",
    "Gloups could not be reached. Check your connection and try again.",
  ],
  ["PASSWORD_TOO_SHORT", `Use at least ${PASSWORD_MIN_LENGTH} characters.`],
  ["SIGNED_OUT", "You are signed out. Sign in, then try again."],
  // Only an assistant's page asks Better Auth something as a signed-in person.
  [
    "UNAUTHORIZED",
    "You are signed out. Go back to your assistant and connect again.",
  ],
  ["USER_ALREADY_EXISTS", TAKEN],
  ["USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL", TAKEN],
  // What the API says of an agent's signed address once it has expired.
  [
    "invalid_signature",
    "This link has expired. Go back to your assistant and connect again.",
  ],
]);

export const messageFor = (code: string) =>
  MESSAGES.get(code) ?? "Something went wrong. Try again.";
