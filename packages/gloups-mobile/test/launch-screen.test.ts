import { createRequire } from "node:module";

import { NodeServices } from "@effect/platform-node";
import { expect, it } from "@effect/vitest";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Predicate from "effect/Predicate";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import * as Str from "effect/String";
import { compileModsAsync, type ConfigPlugin } from "expo/config-plugins";

import app from "../app.json" with { type: "json" };

const require = createRequire(import.meta.url);

/** What draws the launch screen, in the order `app.json` names it. */
const plugins = Arr.flatMap(app.expo.plugins, (named) => {
  const [name, options] = Predicate.isString(named) ? [named, {}] : named;

  if (name === "expo-splash-screen") {
    // SAFETY: the plugin of this Expo module, which its package exports.
    const module = require(`${name}/app.plugin.js`) as {
      readonly default: ConfigPlugin<unknown>;
    };

    return [
      (config: ReturnType<ConfigPlugin>) => module.default(config, options),
    ];
  }

  // SAFETY: each of ours exports one plugin that takes no options.
  return name === "./plugins/with-launch-color.cjs"
    ? [require(`.${name}`) as ConfigPlugin]
    : [];
});

it.effect("the app opens on its own colour, in light and dark", () =>
  Effect.gen(function* () {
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
    yield* Effect.promise(() =>
      compileModsAsync(
        Arr.reduce(
          plugins,
          // Where Expo's own plugins look for theirs.
          { _internal: { projectRoot }, name: "Gloups", slug: "gloups" },
          (config: ReturnType<ConfigPlugin>, add) => add(config)
        ),
        { platforms: ["ios"], projectRoot }
      )
    );

    const storyboard = yield* fs.readFileString(
      path.join(projectRoot, "ios/HelloWorld/SplashScreen.storyboard")
    );
    expect(
      Arr.filter(
        Str.split(storyboard, "\n"),
        Str.includes('key="backgroundColor"')
      )
    ).toStrictEqual([expect.stringContaining('name="SplashScreenBackground"')]);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer))
);
