import * as SecureStore from "expo-secure-store";

/** Each test reads the keychain afresh, as a cold start does. */
function freshSession(): typeof import("./session") {
  let module: typeof import("./session") | undefined;
  jest.isolateModules(() => {
    module = require("./session") as typeof import("./session");
  });

  if (module === undefined) {
    throw new Error("session module did not load");
  }
  return module;
}

describe("the session kept on the phone", () => {
  beforeEach(async () => {
    for (const key of [
      "gloups.session",
      "gloups.installationId",
      "gloups.accessToken",
      "gloups.refreshToken",
    ]) {
      await SecureStore.deleteItemAsync(key);
    }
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
    await SecureStore.setItemAsync("gloups.refreshToken", "old-refresh");
    const session = freshSession();
    await session.writeSession({
      email: "",
      token: "signed.token",
      userId: "user-1",
    });

    await session.forgetSession();

    await expect(session.readSession()).resolves.toBeNull();
    await expect(freshSession().readSession()).resolves.toBeNull();
    await expect(
      SecureStore.getItemAsync("gloups.refreshToken")
    ).resolves.toBeNull();
  });

  it("reads a damaged entry as no session rather than failing", async () => {
    await SecureStore.setItemAsync("gloups.session", "{not json");

    await expect(freshSession().readSession()).resolves.toBeNull();
  });
});
