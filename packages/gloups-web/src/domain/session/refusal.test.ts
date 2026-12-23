import { describe, expect, it } from "bun:test";

import { SignedOut, TooManyRequests } from "@gloups/contracts";
import { HttpApiClientError } from "effect/http-api";

import { codeOf, messageFor } from "./refusal.ts";

const { HttpApiClientError: ClientError } = HttpApiClientError;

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

describe("codeOf", () => {
  it("tells a lost connection from an answer that is wrong", () => {
    expect(codeOf(ClientError.make({ kind: "TransportError" }))).toBe(
      "NETWORK"
    );
    expect(
      codeOf(ClientError.make({ kind: "StatusCodeError", status: 500 }))
    ).toBe("UNKNOWN");
  });

  it("names what the API refuses on purpose", () => {
    expect(codeOf(SignedOut.make({}))).toBe("SIGNED_OUT");
    expect(codeOf(TooManyRequests.make({}))).toBe("HTTP_429");
  });
});
