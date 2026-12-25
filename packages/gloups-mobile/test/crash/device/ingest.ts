import { gunzipSync } from "node:zlib";

/**
 * Stands for Sentry on this computer: receives what the app sends, and fails
 * when a report holds a mark of `marks.ts` or a field not in the list below.
 * Every body it receives is kept as it came, unpacked, in the folder given.
 *
 *   node test/crash/device/ingest.ts <folder>
 *
 * It says its port, another one each time: leave it on until the end. Then
 * build the app of `app.ts` for release, with
 *
 *   EXPO_PUBLIC_CRASH_DSN=http://public@localhost:<port>/1 expo prebuild
 *
 * and test/crash/device/app.ts as the bundle's entry: `ENTRY_FILE` in
 * ios/.xcode.env.local, `entryFile` in android/app/build.gradle. An Android
 * release also needs `android:usesCleartextTraffic="true"` in its manifest,
 * and `adb reverse tcp:<port> tcp:<port>`. Press each button. A crash is sent when
 * the app is opened again.
 */
import {
  NodeHttpServer,
  NodeRuntime,
  NodeServices,
} from "@effect/platform-node";
import * as Arr from "effect/Array";
import * as Clock from "effect/Clock";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as HttpServer from "effect/http/HttpServer";
import * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
import * as Layer from "effect/Layer";
import * as Predicate from "effect/Predicate";
import * as Record from "effect/Record";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { EMAIL, MEAL } from "./marks.ts";

const FRAME =
  "(filename|function|module|package|platform|image_addr|instruction_addr|symbol_addr|lineno|colno|in_app)";
const STACK = `stacktrace(\\.frames(\\.${FRAME})?|\\.registers|\\.snapshot)?`;

/** Every field a report may hold, as the path to it. */
const ALLOWED = new RegExp(
  `^(${Arr.join(
    [
      "(event_id|timestamp|platform|level|environment|release|dist|contexts)",
      "exception(\\.values)?",
      "exception\\.values\\.(type|thread_id|mechanism(\\.(type|handled|synthetic))?)",
      `exception\\.values\\.${STACK}`,
      "threads(\\.values)?",
      "threads\\.values\\.(id|crashed|current|main)",
      `threads\\.values\\.${STACK}`,
      "debug_meta(\\.images)?",
      "debug_meta\\.images\\.(type|debug_id|uuid|code_id|code_file|debug_file|image_addr|image_size|image_vmaddr|arch)",
    ],
    "|"
  )})$`,
  "u"
);

/** The path to every value of `json`, through its lists. */
const pathsOf = (json: unknown, path = ""): readonly string[] =>
  Arr.isArray(json)
    ? Arr.flatMap(json, (item) => pathsOf(item, path))
    : Predicate.isObject(json)
      ? Arr.flatMap(
          Record.toEntries(json as Record<string, unknown>),
          ([key, value]) => {
            const to = path === "" ? key : `${path}.${key}`;

            return [to, ...pathsOf(value, to)];
          }
        )
      : [];

const parse = Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.Unknown));

const Item = Schema.fromJsonString(Schema.Struct({ type: Schema.String }));

/** What is wrong with a body an SDK sent. */
const problems = Effect.fn("problems")(function* (body: string) {
  const [, item, payload] = Str.split(body, "\n");
  const { type } = yield* Schema.decodeUnknownEffect(Item)(item);
  const event = yield* parse(payload);

  return [
    ...(type === "event" ? [] : [`sent a ${type}`]),
    ...Arr.map(
      Arr.filter(Arr.dedupe(pathsOf(event)), (path) => !ALLOWED.test(path)),
      (path) => `holds ${path}`
    ),
    ...Arr.map(
      Arr.filter([MEAL, EMAIL], (mark) => Str.includes(mark)(body)),
      (mark) => `holds ${mark}`
    ),
  ];
});

const receive = (folder: string) =>
  Effect.gen(function* () {
    const request = yield* HttpServerRequest.HttpServerRequest;
    const fs = yield* FileSystem.FileSystem;
    const sent = yield* request.arrayBuffer;
    const bytes = Buffer.from(sent);
    const body = (
      request.headers["content-encoding"] === "gzip" ? gunzipSync(bytes) : bytes
    ).toString("utf-8");

    const at = yield* Clock.currentTimeMillis;
    yield* fs.makeDirectory(folder, { recursive: true });
    yield* fs.writeFileString(`${folder}/${at}.envelope`, body);
    const found = yield* problems(body);
    yield* Console.log(
      `${request.method} ${request.url} ${bytes.length} bytes`,
      Arr.isArrayEmpty(found) ? "clean" : found
    );

    return HttpServerResponse.empty({ status: 200 });
  });

const [folder = "."] = process.argv.slice(2);

HttpServer.serve(receive(folder)).pipe(
  Layer.merge(Layer.effectDiscard(HttpServer.logAddress)),
  Layer.provide(NodeHttpServer.layerTest),
  Layer.provide(NodeServices.layer),
  Layer.launch,
  NodeRuntime.runMain
);
