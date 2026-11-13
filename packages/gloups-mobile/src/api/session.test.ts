import { sessionStore } from "./session";
import type { Keychain, SessionStore } from "./session";

/** A keychain that outlives every launch of the test, as the real one does. */
const memoryKeychain = (): Keychain & { entries: Map<string, string> } => {
  const entries = new Map<string, string>();

  return {
    deleteItemAsync: (key) => {
      entries.delete(key);

      return Promise.resolve();
    },
    entries,
    getItemAsync: (key) => Promise.resolve(entries.get(key) ?? null),
    setItemAsync: (key, value) => {
      entries.set(key, value);

      return Promise.resolve();
    },
  };
};

describe("the session kept on the phone", () => {
  let keychain = memoryKeychain();

  /** Each test reads the keychain afresh, as a cold start does. */
  const freshSession = (): SessionStore => sessionStore(keychain);

  beforeEach(() => {
    keychain = memoryKeychain();
  });

  it("finds no session on a phone that never signed in", async () => {
    await expect(freshSession().readSession()).resolves.toBeNull();
  });

  it("keeps the token, the account and the address across launches", async () => {
    await freshSession().writeSession({
      email: "ada@example.test",
      token: "signed.token",
      userId: "user-1",
    });

    await expect(freshSession().readSession()).resolves.toEqual({
      email: "ada@example.test",
      token: "signed.token",
      userId: "user-1",
    });
  });

  it("forgets the session, and whatever the anonymous sign-in left behind", async () => {
    await keychain.setItemAsync("gloups.refreshToken", "old-refresh");
    const session = freshSession();
    await session.writeSession({
      email: "",
      token: "signed.token",
      userId: "user-1",
    });

    await session.forgetSession();

    await expect(session.readSession()).resolves.toBeNull();
    await expect(freshSession().readSession()).resolves.toBeNull();
    expect(keychain.entries.has("gloups.refreshToken")).toBe(false);
  });

  it("reads a damaged entry as no session rather than failing", async () => {
    await keychain.setItemAsync("gloups.session", "{not json");

    await expect(freshSession().readSession()).resolves.toBeNull();
  });
});
