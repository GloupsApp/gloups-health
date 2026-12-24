import { describe, expect, it } from "bun:test";

import {
  destinationOf,
  goesElsewhere,
  grantedScope,
  hostOf,
  requestedScopes,
} from "./scopes.ts";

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

describe("destinationOf", () => {
  it("tells a site from an app on this device, whatever else the address holds", () => {
    expect(
      destinationOf("https://claude.ai@evil.example:8443/callback?x=claude.ai")
    ).toEqual({ host: "evil.example:8443" });
    for (const local of [
      "http://localhost:4100/callback",
      "http://127.0.0.1/callback",
      "http://[::1]:9/callback",
      "synthetic-app://callback",
    ]) {
      expect(destinationOf(local)).toEqual({ host: null });
    }
  });

  it("knows nothing of what is no address", () => {
    expect(destinationOf(null)).toBeNull();
    expect(destinationOf("not a url")).toBeNull();
  });
});

describe("goesElsewhere", () => {
  it("is true of another site alone", () => {
    const claimed = "assistant.example";

    expect(goesElsewhere({ claimed, sentTo: "evil.example" })).toBe(true);
    expect(
      goesElsewhere({ claimed, sentTo: "assistant.example.evil.example" })
    ).toBe(true);
    expect(goesElsewhere({ claimed, sentTo: "www.assistant.example" })).toBe(
      false
    );
    expect(goesElsewhere({ claimed: null, sentTo: "evil.example" })).toBe(
      false
    );
    expect(goesElsewhere({ claimed, sentTo: null })).toBe(false);
  });
});
