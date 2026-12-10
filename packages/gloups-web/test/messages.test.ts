import { describe, expect, it } from "bun:test";

import { AsyncResult } from "effect/reactivity";

import { authRefused, failureCode, messageFor } from "../src/lib/messages";

describe("messageFor", () => {
  it("puts a known refusal in words", () => {
    expect(messageFor("INVALID_EMAIL_OR_PASSWORD")).toBe(
      "That email and password do not match."
    );
  });

  it("falls back to the general message for anything unlisted", () => {
    expect(messageFor("HTTP_418")).toBe("Something went wrong. Try again.");
  });
});

describe("failureCode", () => {
  it("is null while the query has not failed", () => {
    expect(failureCode(AsyncResult.initial())).toBeNull();
    expect(failureCode(AsyncResult.success({}))).toBeNull();
  });

  it("is the refusal code once it has", () => {
    expect(failureCode(AsyncResult.fail(authRefused("SIGNED_OUT")))).toBe(
      "SIGNED_OUT"
    );
  });
});
