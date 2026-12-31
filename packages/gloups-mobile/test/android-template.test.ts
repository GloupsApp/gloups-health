import { NodeServices } from "@effect/platform-node";
import { expect, it } from "@effect/vitest";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Predicate from "effect/Predicate";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import * as Record from "effect/Record";
import * as Str from "effect/String";
import { compileModsAsync, type ConfigPlugin } from "expo/config-plugins";

import app from "../app.json" with { type: "json" };
import fr from "../locales/fr.json" with { type: "json" };

const APPLICATION =
  "android/app/src/main/java/com/helloworld/MainApplication.kt";

/** Expo's own Android project, once the app's plugins have written to it. */
const generated = Effect.gen(function* () {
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

  const ours = Arr.filter(
    Arr.filter(app.expo.plugins, Predicate.isString),
    Str.startsWith("./plugins/")
  );

  const plugins = yield* Effect.forEach(
    ours,
    (file) =>
      Effect.promise(
        (): Promise<{ readonly default: ConfigPlugin }> =>
          import(new URL(`../${file}`, import.meta.url).href)
      ),
    { concurrency: 1 }
  );

  const write = Effect.promise(() =>
    compileModsAsync(
      Arr.reduce(
        plugins,
        { name: "Gloups", slug: "gloups" },
        (config, plugin) => plugin.default(config)
      ),
      { projectRoot, platforms: ["android"] }
    )
  );
  const read = Effect.all(
    {
      application: fs.readFileString(path.join(projectRoot, APPLICATION)),
      gradle: fs.readFileString(
        path.join(projectRoot, "android/app/build.gradle")
      ),
      strings: fs.readFileString(
        path.join(projectRoot, "android/app/src/main/res/values/strings.xml")
      ),
    },
    { concurrency: 1 }
  );

  yield* write;
  const once = yield* read;
  yield* write;
  const twice = yield* read;

  return { once, twice };
}).pipe(Effect.scoped, Effect.provide(NodeServices.layer));

it.effect("a release keeps its native symbols, for the store's crashes", () =>
  Effect.gen(function* () {
    const { once } = yield* generated;

    expect(once.gradle).toContain(
      "android.buildTypes.release.ndk.debugSymbolLevel = 'FULL'"
    );
  })
);

it.effect("a flag read before the override is logged", () =>
  Effect.gen(function* () {
    const { once } = yield* generated;

    expect(once.application).toContain(")?.let { android.util.Log.w(");
  })
);

it.effect("a second prebuild changes nothing", () =>
  Effect.gen(function* () {
    const { once, twice } = yield* generated;

    expect(twice).toStrictEqual(once);
  })
);

it.effect(
  "the system's settings name our notifications in both languages",
  () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const vendor = yield* path.fromFileUrl(
        new URL(import.meta.resolve("expo-notifications/package.json"))
      );
      const theirs = yield* fs.readFileString(
        path.join(vendor, "../android/src/main/res/values/strings.xml")
      );
      const { once } = yield* generated;
      const [name, ...others] = Record.keys(fr.android);

      expect(others).toStrictEqual([]);
      // Without the vendor's string of that name, ours names nothing.
      expect(theirs).toContain(`<string name="${name}">`);
      // Without a default, Android refuses the French one in a release.
      expect(once.strings).toContain(
        `<string name="${name}">Timers and reminders</string>`
      );
    }).pipe(Effect.provide(NodeServices.layer))
);
