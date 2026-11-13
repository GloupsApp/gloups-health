jest.mock("expo-constants", () => ({
  __esModule: true,
  default: { expoConfig: { extra: { apiUrl: "http://api" } } },
}));

import { MCP_URL, connectedAgents, disconnectAgent, hostOf } from "./agents";
import { writeSession } from "./session";

function answer(status: number, body?: unknown): jest.Mock {
  const fetch = jest.fn(
    async () =>
      new Response(body === undefined ? null : JSON.stringify(body), { status })
  );

  globalThis.fetch = fetch as unknown as typeof globalThis.fetch;

  return fetch;
}

const agent = {
  clientId: "client-1",
  connectedAt: "2026-11-09T12:00:00.000Z",
  icon: null,
  name: "Synthetic Assistant",
  scopes: ["meals:read"],
  uri: "https://assistant.example/about",
};

beforeEach(async () => {
  await writeSession({
    email: "ada@example.test",
    token: "token.signature",
    userId: "user-1",
  });
});

describe("connected assistants", () => {
  it("lists what the server knows, with the session", async () => {
    const fetch = answer(200, { agents: [agent] });

    await expect(connectedAgents()).resolves.toEqual([agent]);
    expect(fetch).toHaveBeenCalledWith(
      "http://api/me/agents",
      expect.objectContaining({
        headers: expect.objectContaining({
          authorization: "Bearer token.signature",
        }),
      })
    );
  });

  it("disconnects one by its client id, escaped", async () => {
    const fetch = answer(204);

    await disconnectAgent("client/1");

    expect(fetch).toHaveBeenCalledWith(
      "http://api/me/agents/client%2F1",
      expect.objectContaining({ method: "DELETE" })
    );
  });

  it("shows where an assistant says it lives as a host only", () => {
    expect(hostOf(agent.uri)).toBe("assistant.example");
    expect(hostOf("not a url")).toBeNull();
    expect(hostOf(null)).toBeNull();
  });

  it("gives the address to add Gloups with", () => {
    expect(MCP_URL).toBe("http://api/mcp");
  });
});
