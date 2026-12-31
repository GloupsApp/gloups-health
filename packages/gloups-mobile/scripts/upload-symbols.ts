import * as Credentials from "@distilled.cloud/sentry/Credentials";
/**
 * Sends Sentry what makes a finished EAS build's crashes readable: the source
 * map of its JavaScript, and the symbols of its native code.
 *
 *   bun run symbols:upload --platform ios|android [eas-build-id]
 *
 * Without an id, it takes the latest finished build. The token comes from
 * SENTRY_AUTH_TOKEN, or from the field of that name of the item "Sentry token"
 * in the Proton Pass vault "Gloups", or the vault GLOUPS_PASS_VAULT names.
 * SENTRY_URL names another server than Sentry's European one.
 */
import { NodeRuntime, NodeServices } from "@effect/platform-node";
import * as Arr from "effect/Array";
import { Argument, Command, Flag } from "effect/cli";
import * as Config from "effect/Config";
import * as Console from "effect/Console";
import * as Digest from "effect/crypto/Digest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as HttpClient from "effect/http/HttpClient";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";

import {
  type Platform,
  ReleaseError,
  run,
  symbolsOf,
} from "./symbols/release.ts";
import { uploadBundle, uploadDebugFile } from "./symbols/sentry.ts";

const eas = (...args: readonly string[]) =>
  run("bunx", "eas-cli@27.5.0", ...args, "--json");

const Build = Schema.Struct({
  appBuildVersion: Schema.String,
  appVersion: Schema.String,
  artifacts: Schema.Struct({
    applicationArchiveUrl: Schema.String,
    buildArtifactsUrl: Schema.String,
  }),
  id: Schema.String,
  platform: Schema.Literals(["ANDROID", "IOS"]),
});

const decodeBuild = Schema.decodeUnknownEffect(Schema.fromJsonString(Build));
const decodeBuilds = Schema.decodeUnknownEffect(
  Schema.fromJsonString(Schema.NonEmptyArray(Build))
);

const buildNamed = (id: string) =>
  Effect.flatMap(eas("build:view", id), decodeBuild);

const latestBuild = (platform: Platform) =>
  eas(
    "build:list",
    "--non-interactive",
    "--platform",
    platform,
    "--status",
    "finished",
    "--limit",
    "1"
  ).pipe(
    Effect.flatMap(decodeBuilds),
    Effect.map(([latest]) => latest)
  );

const TOKEN = "SENTRY_AUTH_TOKEN";

/** The one kept for releases, which so need no variable set by hand. */
const keptToken = Effect.gen(function* () {
  const vault = yield* Config.String("GLOUPS_PASS_VAULT").pipe(
    Config.withDefault("Gloups")
  );
  const token = yield* run(
    "pass-cli",
    "item",
    "view",
    "--vault-name",
    vault,
    "--item-title",
    "Sentry token",
    "--field",
    TOKEN
  ).pipe(
    Effect.mapError(() =>
      ReleaseError.make({
        message: `Set ${TOKEN}, or sign in with pass-cli to read it from the vault ${vault}`,
      })
    )
  );

  return Redacted.make(Str.trim(token));
});

const credentials = Effect.gen(function* () {
  const given = yield* Config.option(Config.Redacted(TOKEN));
  const apiKey = yield* Option.match(given, {
    onNone: () => keptToken,
    onSome: Effect.succeed,
  });
  const url = yield* Config.String("SENTRY_URL").pipe(
    Config.withDefault("https://de.sentry.io")
  );

  // The client leaves the API's own path to the address.
  return Credentials.fromApiKey({
    apiBaseUrl: `${Str.replace(url, /\/+$/u, "")}/api/0`,
    apiKey,
  });
}).pipe(Layer.unwrap);

const download = Effect.fn("download")(function* (url: string, file: string) {
  const fs = yield* FileSystem.FileSystem;
  const client = yield* HttpClient.HttpClient;
  const response = yield* HttpClient.filterStatusOk(client).get(url);

  yield* Stream.run(response.stream, fs.sink(file));
});

const command = Command.make(
  "upload-symbols",
  {
    id: Argument.String("build").pipe(
      Argument.withDescription("The EAS build, instead of the latest one"),
      Argument.optional
    ),
    platform: Flag.Literals("platform", ["ios", "android"]).pipe(
      Flag.withDescription("The platform of the latest build")
    ),
  },
  Effect.fn(function* ({ id, platform }) {
    const fs = yield* FileSystem.FileSystem;
    const build = yield* Option.match(id, {
      onNone: () => latestBuild(platform),
      onSome: buildNamed,
    });
    yield* Console.log(
      `Symbols of ${build.platform} ${build.appVersion} (${build.appBuildVersion})`
    );

    const folder = yield* fs.makeTempDirectoryScoped();
    const { applicationArchiveUrl, buildArtifactsUrl } = build.artifacts;
    yield* download(applicationArchiveUrl, `${folder}/archive.zip`);
    yield* run("unzip", "-qo", `${folder}/archive.zip`, "-d", folder);
    yield* download(buildArtifactsUrl, `${folder}/artifacts.tar.gz`);
    yield* run("tar", "-xzf", `${folder}/artifacts.tar.gz`, "-C", folder);

    const { sourceMap, symbols } = yield* symbolsOf({
      build: build.id,
      folder,
      platform,
    });

    yield* uploadBundle({
      dist: build.appBuildVersion,
      file: sourceMap,
      release: `gloups-mobile.${build.appVersion}`,
    });
    yield* Console.log(sourceMap.name);

    // One that is refused does not keep the others from being sent.
    const [, refused] = yield* Effect.partition(symbols, (symbol) =>
      Effect.gen(function* () {
        const file = yield* symbol;
        yield* uploadDebugFile(file);
        yield* Console.log(file.name);
      })
    );

    if (Arr.isArrayNonEmpty(refused)) {
      return yield* ReleaseError.make({
        message: Arr.join(
          Arr.map(refused, ({ message }) => message),
          "\n"
        ),
      });
    }
  }, Effect.scoped)
);

Command.run(command, { version: "1.0.0" }).pipe(
  Effect.provide(
    Layer.mergeAll(
      credentials,
      FetchHttpClient.layer,
      Digest.layerWebCrypto
    ).pipe(Layer.provideMerge(NodeServices.layer))
  ),
  NodeRuntime.runMain
);
