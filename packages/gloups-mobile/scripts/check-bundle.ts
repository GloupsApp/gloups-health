/**
 * Bundles the app as Xcode and Gradle do, in development and in release, and
 * fails when React or Sentry's JavaScript is in a bundle, or a release is over
 * its size budget.
 *
 *   bun run bundle [--platform ios|android]
 */
import { NodeRuntime, NodeServices } from "@effect/platform-node";
import * as Arr from "effect/Array";
import { Command, Flag } from "effect/cli";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import * as Schema from "effect/Schema";

import { problems } from "./bundle-problems.ts";

class BundleError extends Schema.TaggedError<
  BundleError,
  { readonly brand: unique symbol }
>()("BundleError", {
  message: Schema.String,
}) {}

const bundle = Effect.fn("bundle")(function* (options: {
  readonly entry: string;
  readonly output: string;
  readonly platform: string;
  readonly release: boolean;
}) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const map = `${options.output}.map`;

  yield* fs.makeDirectory(path.dirname(options.output), { recursive: true });

  const exitCode = yield* spawner.exitCode(
    ChildProcess.make(
      "expo",
      [
        "export:embed",
        "--platform",
        options.platform,
        "--dev",
        `${!options.release}`,
        // Absolute, as the native builds pass it: Metro resolves a relative one
        // from the workspace's root.
        "--entry-file",
        path.resolve(options.entry),
        "--bundle-output",
        options.output,
        "--sourcemap-output",
        map,
      ],
      { extendEnv: true, stdout: "inherit", stderr: "inherit" }
    )
  );

  if (exitCode !== 0) {
    return yield* BundleError.make({
      message: `${options.entry} did not bundle`,
    });
  }

  const { size } = yield* fs.stat(options.output);

  return { bytes: Number(size), map: yield* fs.readFileString(map) };
});

const check = Effect.fn("check")(function* (
  platform: string,
  release: boolean
) {
  const fs = yield* FileSystem.FileSystem;
  const mode = release ? "release" : "development";
  const scratch = yield* fs.makeTempDirectoryScoped();

  const app = yield* bundle({
    entry: "src/main.ts",
    output: `dist/${platform}/${mode}.js`,
    platform,
    release,
  });

  const control = yield* bundle({
    entry: "test/fixtures/react-control.ts",
    output: `${scratch}/control.js`,
    platform,
    release,
  });

  yield* Console.log(`${platform} ${mode}: ${app.bytes} bytes`);

  return Arr.map(
    problems({ app, control, release }),
    (problem) => `${platform} ${mode}: ${problem}`
  );
}, Effect.scoped);

const command = Command.make(
  "check-bundle",
  {
    platforms: Flag.Literals("platform", ["ios", "android"]).pipe(
      Flag.withDescription("Checks one platform instead of both"),
      Flag.map((platform) => [platform]),
      Flag.withDefault(["ios", "android"])
    ),
  },
  Effect.fn(function* ({ platforms }) {
    // One at a time: a release writes the pre-bundles of every platform.
    const found = yield* Effect.forEach(
      Arr.cartesian(platforms, [false, true]),
      ([platform, release]) => check(platform, release),
      { concurrency: 1 }
    );

    if (Arr.isArrayNonEmpty(Arr.flatten(found))) {
      return yield* BundleError.make({
        message: Arr.join(Arr.flatten(found), "\n"),
      });
    }
  })
);

Command.run(command, { version: "1.0.0" }).pipe(
  Effect.provide(NodeServices.layer),
  NodeRuntime.runMain
);
