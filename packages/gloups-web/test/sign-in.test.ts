import { describe, expect, it } from "bun:test";

import { hostOf } from "../src/lib/api/shared";
import { providerCallback } from "../src/lib/api/sign-in-with-provider";

const signInPage = {
  href: "https://my.gloups.app/sign-in?client_id=agent&sig=signed",
  origin: "https://my.gloups.app",
};

describe("providerCallback", () => {
  it("comes back to the assistant's connection, signed query and all", () => {
    expect(providerCallback(true, signInPage)).toBe(signInPage.href);
  });

  it("lands on the connected assistants otherwise", () => {
    expect(providerCallback(false, signInPage)).toBe(
      "https://my.gloups.app/agents"
    );
  });
});

describe("hostOf", () => {
  it("shows where an assistant says it lives as a bare host", () => {
    expect(hostOf("https://assistant.example/about?ref=gloups")).toBe(
      "assistant.example"
    );
  });

  it("shows nothing for an address that is missing or not one", () => {
    expect(hostOf(null)).toBeNull();
    expect(hostOf(undefined)).toBeNull();
    expect(hostOf("not a url")).toBeNull();
  });
});
