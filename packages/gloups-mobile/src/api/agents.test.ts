import { MCP_URL, connectedAgents, disconnectAgent, hostOf } from "./agents";
import { BASE_URL } from "./client";
import { fakeFetch } from "./fake-fetch";
import type { FetchCall } from "./fake-fetch";
import type { Json } from "./json";
import { writeSession } from "./session";

const answer = (status: number, body?: Json): FetchCall[] =>
  fakeFetch(() =>
    Promise.resolve(
      body === undefined
        ? new Response(null, { status })
        : Response.json(body, { status })
    )
  );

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
    const calls = answer(200, { agents: [agent] });

    await expect(connectedAgents()).resolves.toEqual([agent]);
    expect(calls).toEqual([
      {
        init: expect.objectContaining({
          headers: expect.objectContaining({
            authorization: "Bearer token.signature",
          }),
        }),
        url: `${BASE_URL}/me/agents`,
      },
    ]);
  });

  it("disconnects one by its client id, escaped", async () => {
    const calls = answer(204);

    await disconnectAgent("client/1");

    expect(calls).toEqual([
      {
        init: expect.objectContaining({ method: "DELETE" }),
        url: `${BASE_URL}/me/agents/client%2F1`,
      },
    ]);
  });

  it("shows where an assistant says it lives as a host only", () => {
    expect(hostOf(agent.uri)).toBe("assistant.example");
    expect(hostOf("not a url")).toBeNull();
    expect(hostOf(null)).toBeNull();
  });

  it("gives the address to add Gloups with", () => {
    expect(MCP_URL).toBe(`${BASE_URL}/mcp`);
  });
});
