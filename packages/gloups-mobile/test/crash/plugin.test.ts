import { createRequire } from "node:module";

import { NodeServices } from "@effect/platform-node";
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import * as Str from "effect/String";
import { compileModsAsync, type ConfigPlugin } from "expo/config-plugins";
import { afterEach, vi } from "vitest";

const DSN = "https://0123abcd@o1.ingest.de.sentry.io/42";

const FILES = {
  android: "android/app/src/main/java/com/helloworld/MainApplication.kt",
  ios: "ios/HelloWorld/AppDelegate.swift",
};

const plugin = createRequire(import.meta.url)(
  "../../plugins/with-crash-reporting.cjs"
) as ConfigPlugin;

/** The app's config, with what the plugin adds to it. */
const configured = () =>
  plugin({ name: "Gloups", slug: "gloups", version: "1.2.3" });

afterEach(() => {
  vi.unstubAllEnvs();
});

/** Expo's own project, and what the plugin writes to it at each address. */
const prebuilt = Effect.fnUntraced(
  function* (platform: "android" | "ios", addresses: readonly string[]) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;

    const template = yield* path.fromFileUrl(
      new URL(import.meta.resolve("expo/template.tgz"))
    );
    const projectRoot = yield* fs.makeTempDirectoryScoped();
    yield* spawner.exitCode(
      ChildProcess.make("tar", [
        "-xzf",
        template,
        "-C",
        projectRoot,
        "--strip-components=1",
      ])
    );
    const read = fs.readFileString(path.join(projectRoot, FILES[platform]));

    const before = yield* read;
    const after = yield* Effect.forEach(
      addresses,
      (address) => {
        vi.stubEnv("EXPO_PUBLIC_CRASH_DSN", address);

        return Effect.andThen(
          Effect.promise(() =>
            compileModsAsync(configured(), {
              platforms: [platform],
              projectRoot,
            })
          ),
          read
        );
      },
      { concurrency: 1 }
    );

    return { after, before };
  },
  Effect.scoped,
  Effect.provide(NodeServices.layer)
);

for (const { platform, react, start } of [
  {
    platform: "android",
    react: "loadReactNative(this)",
    start: "RNSentrySDK.init(this)",
  },
  {
    platform: "ios",
    react: "ExpoReactNativeFactory(delegate: delegate)",
    start: "RNSentryStart.start(options: options)",
  },
] as const) {
  describe(platform, () => {
    it.effect("starts Sentry before React Native, at our address", () =>
      Effect.gen(function* () {
        const { after } = yield* prebuilt(platform, [DSN]);
        const [source = ""] = after;

        expect(source).toContain(`options.dsn = "${DSN}"`);
        expect(source).toContain('= "gloups-mobile.1.2.3"');
        expect(source).not.toMatch(/__[A-Z]+__/u);
        expect(source).toContain(react);
        expect(Str.split(source, react)[0]).toContain(start);
      })
    );

    it.effect(
      "changes the address, and nothing else, at a second prebuild",
      () =>
        Effect.gen(function* () {
          const { after } = yield* prebuilt(platform, [
            DSN,
            DSN,
            "http://public@localhost:8098/7",
          ]);
          const [first = "", second, third] = after;

          expect(second).toBe(first);
          expect(third).toBe(
            Str.replace(first, DSN, "http://public@localhost:8098/7")
          );
        })
    );

    it.effect("leaves the app as it is without an address", () =>
      Effect.gen(function* () {
        const { after, before } = yield* prebuilt(platform, [""]);

        expect(after).toStrictEqual([before]);
      })
    );
  });
}

/** The plugin, with that address to refuse. */
const givenAddress = (address: string) => {
  vi.stubEnv("EXPO_PUBLIC_CRASH_DSN", address);

  return configured;
};

it.effect("a build of EAS names its mapping by its own id, on Android", () =>
  Effect.gen(function* () {
    const { after: local } = yield* prebuilt("android", [DSN]);
    vi.stubEnv("EAS_BUILD_ID", "2f3eb934-d339-4b64-89cf-1becb87b00be");
    const { after: onEas } = yield* prebuilt("android", [DSN]);

    expect(local[0]).toContain("options.proguardUuid = null");
    expect(onEas[0]).toContain(
      'options.proguardUuid = "2f3eb934-d339-4b64-89cf-1becb87b00be"'
    );
  })
);

describe("an address", () => {
  it("is of the European region over HTTPS, or of this computer", () => {
    for (const accepted of [
      DSN,
      "http://public@localhost:8098/1",
      "http://public@127.0.0.1:8098/1",
    ]) {
      expect(givenAddress(accepted)).not.toThrow();
    }

    for (const elsewhere of [
      "http://0123abcd@o1.ingest.de.sentry.io/42",
      "https://0123abcd@o1.ingest.us.sentry.io/42",
      "https://0123abcd@o1.ingest.sentry.io/42",
      "https://0123abcd@ingest.de.sentry.io.example.test/42",
      "https://0123abcd@example.test/42",
    ]) {
      expect(givenAddress(elsewhere)).toThrow("European region");
    }
  });

  it("holds a public key and a project, and nothing else", () => {
    for (const malformed of [
      "https://o1.ingest.de.sentry.io/42",
      "https://0123abcd:secret@o1.ingest.de.sentry.io/42",
      "https://0123$abcd@o1.ingest.de.sentry.io/42",
      "https://0123abcd@o1.ingest.de.sentry.io/42?a=b",
      "https://0123abcd@o1.ingest.de.sentry.io/42#a",
      "https://0123abcd@o1.ingest.de.sentry.io/api/telemetry/crashes/42",
      "https://0123abcd@o1.ingest.de.sentry.io/",
    ]) {
      expect(givenAddress(malformed)).toThrow("public key");
    }
  });
});
