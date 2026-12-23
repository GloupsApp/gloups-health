import { describe, expect, it } from "bun:test";

import { grantedScope, hostOf, requestedScopes } from "./scopes.ts";

describe("requestedScopes", () => {
  it("keeps the permissions it knows, in a stable order, without the plumbing ones", () => {
    expect(
      requestedScopes("plan:write offline_access meals:read admin body:read")
    ).toEqual(["meals:read", "body:read", "plan:write"]);
  });

  it("reads no scope as no permission", () => {
    expect(requestedScopes(null)).toEqual([]);
    expect(requestedScopes("")).toEqual([]);
  });
});

describe("grantedScope", () => {
  it("sends back what was kept, and staying connected only when it was asked", () => {
    expect(grantedScope(["meals:read"], "meals:read offline_access")).toBe(
      "meals:read offline_access"
    );
    expect(grantedScope(["meals:read"], "meals:read body:read")).toBe(
      "meals:read"
    );
  });

  it("never grants staying connected on its own", () => {
    expect(grantedScope([], null)).toBe("");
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
