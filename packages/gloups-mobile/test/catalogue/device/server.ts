/**
 * Serves catalogues to the app of `app.ts`: the one an earlier build left, a
 * list of changes, and a large one that it cuts, or replaces by a page, when it
 * is asked to.
 *
 *   node test/catalogue/device/server.ts
 *
 * It says its port, another one each time: leave it on until the end. Then
 * build the app for release with http://localhost:<port> as `apiUrl` in app.json
 * and test/catalogue/device/app.ts as the bundle's entry: `ENTRY_FILE` in
 * ios/.xcode.env.local, `entryFile` in android/app/build.gradle. On Android,
 * `adb reverse tcp:<port> tcp:<port>` too, and cleartext traffic allowed.
 * The app checks by itself, and shows how each check went.
 */
import { gzipSync } from "node:zlib";

import {
  NodeHttpServer,
  NodeRuntime,
  NodeServices,
} from "@effect/platform-node";
import * as Arr from "effect/Array";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as HttpRouter from "effect/http/HttpRouter";
import * as HttpServer from "effect/http/HttpServer";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";

import { Changes } from "../../../src/catalogue/services/offline-rows.ts";
import { buildCatalogue, ham, type Shelf, spread } from "../build-catalogue.ts";
import { COLA, HAM, MANY, NEXT, OLD } from "./marks.ts";

const cola = { ...ham, barcode: COLA, name: "Cola" };

const built = Effect.fnUntraced(function* (shelf: Shelf) {
  const files = yield* FileSystem.FileSystem;
  const folder = yield* files.makeTempDirectoryScoped();
  yield* buildCatalogue(`${folder}/catalogue.db`, shelf);

  return yield* files.readFile(`${folder}/catalogue.db`);
}, Effect.scoped);

const many = Arr.makeBy(MANY, (at) => ({
  ...spread,
  barcode: `2${Str.padStart(`${at}`, 12, "0")}`,
  name: `Pâte à tartiner numéro ${at}`,
}));

const gzipped = (body: Stream.Stream<Uint8Array, unknown>) =>
  HttpServerResponse.stream(body, { headers: { "content-encoding": "gzip" } });

/** What the next request for the whole file gets. */
type Mode = "cut" | "page" | "whole";

const routes = Effect.gen(function* () {
  const old = yield* built({ rows: [ham, spread] });
  const whole = yield* Effect.map(built({ rows: [cola, ...many] }), (file) =>
    gzipSync(file)
  );
  const changes = yield* Schema.encodeEffect(Changes)({
    deleted: [spread.barcode],
    from: OLD,
    to: NEXT,
    upserts: [{ ...ham, barcode: HAM, kcal: 120, name: "Jambon blanc" }, cola],
  });
  const packedChanges = new Uint8Array(gzipSync(changes));
  let mode: Mode = "whole";
  yield* Console.log(`${whole.length} bytes for ${MANY} products`);

  const pieces = Stream.fromIterable(
    Arr.map(
      Arr.range(0, Math.ceil(whole.length / 65_536) - 1),
      (at) => new Uint8Array(whole.subarray(at * 65_536, (at + 1) * 65_536))
    )
  );
  const answers: Readonly<
    Record<Mode, () => HttpServerResponse.HttpServerResponse>
  > = {
    cut: () =>
      gzipped(
        pieces.pipe(
          Stream.take(20),
          Stream.concat(Stream.fail("the network goes"))
        )
      ),
    page: () => HttpServerResponse.text("<html>Hotel</html>"),
    whole: () => gzipped(pieces),
  };

  const router = yield* HttpRouter.HttpRouter;
  yield* router.add(
    "GET",
    "/seed",
    Effect.succeed(HttpServerResponse.uint8Array(old))
  );
  yield* router.add("GET", "/mode/:mode", (request) => {
    const asked = Str.slice(request.url, "/mode/".length);
    mode = asked === "cut" || asked === "page" ? asked : "whole";

    return Effect.succeed(HttpServerResponse.empty());
  });
  yield* router.add("GET", "/catalog/offline/delta.json", () =>
    Stream.succeed(packedChanges).pipe(gzipped, Effect.succeed)
  );
  yield* router.add("GET", "/catalog/offline/catalog.sqlite", (request) =>
    Effect.as(
      Console.log(request.url, mode, request.headers["authorization"]),
      request.headers["authorization"] === "Bearer synthetic"
        ? answers[mode]()
        : HttpServerResponse.empty({ status: 401 })
    )
  );
});

const Routes = Layer.effectDiscard(routes);

HttpRouter.serve(Routes).pipe(
  Layer.merge(Layer.effectDiscard(HttpServer.logAddress)),
  Layer.provide(NodeHttpServer.layerTest),
  Layer.provide(NodeServices.layer),
  Layer.launch,
  NodeRuntime.runMain
);
