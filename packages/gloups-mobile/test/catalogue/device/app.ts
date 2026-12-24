// The catalogue on a phone's own SQLite, files and network. It stands for
// src/main.ts in a release build; server.ts beside it says how to run both.
import "../../../src/native/runtime.ts";
import * as Native from "@effect/ui-native/Native";
import * as NativeApp from "@effect/ui-native/NativeApp";
import * as NativeHttpClient from "@effect/ui-native/NativeHttpClient";
import type { OfflineManifest } from "@gloups/domain/Catalogue.external";
import * as Arr from "effect/Array";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Equal from "effect/Equal";
import * as HttpClient from "effect/http/HttpClient";
import * as Layer from "effect/Layer";
import * as KeyValueStore from "effect/persistence/KeyValueStore";
import * as Rec from "effect/Record";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as Command from "effect/ui/Command";
import * as UiSchema from "effect/ui/UiSchema";

import { expo } from "../../../app.json";
import { OfflineCatalogue } from "../../../src/catalogue/services/OfflineCatalogue.ts";
import * as Files from "../../../src/native/services/Files.ts";
import * as Locales from "../../../src/native/services/Locales.ts";
import * as Sqlite from "../../../src/native/services/Sqlite.ts";
import * as Storage from "../../../src/native/services/Storage.ts";
import { AMERICAN, COLA, HAM, MANY, NEXT, OLD } from "./marks.ts";

const BASE = expo.extra.apiUrl;

class Wrong extends Schema.TaggedError<
  Wrong,
  { readonly brand: unique symbol }
>()("Wrong", { found: Schema.Unknown, expected: Schema.Unknown }) {}

/** Fails unless the effect answers that. */
const is =
  (expected: unknown) =>
  <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    Effect.flatMap(effect, (found) =>
      Equal.equals(found, expected)
        ? Effect.void
        : Effect.fail(Wrong.make({ expected, found }))
    );

const phone = Layer.mergeAll(
  Files.layer,
  Locales.layer,
  NativeHttpClient.layer,
  Sqlite.layer,
  Storage.layer
);

/** One launch of the app, as far as the catalogue goes. */
const launch = OfflineCatalogue.layer({
  baseUrl: BASE,
  token: Effect.succeed(Redacted.make("synthetic")),
});

const said = OfflineCatalogue.use(({ state }) =>
  state.pipe(
    Stream.filter(({ arriving }) => arriving === null),
    Stream.runHead,
    Effect.flatMap(Effect.fromOption)
  )
);
const held = Effect.map(said, (state) => state.held);
const failed = Effect.map(said, (state) => state.failed);
const nameOf = (barcode: string) =>
  OfflineCatalogue.use(({ lookup }) => lookup(barcode)).pipe(
    Effect.map((product) => product?.name ?? null)
  );
const search = (text: string) =>
  OfflineCatalogue.use((catalogue) => catalogue.search(text)).pipe(
    Effect.map(Arr.map(({ name }) => name))
  );
const bring = (manifest: OfflineManifest) =>
  OfflineCatalogue.use(({ fetch }) => fetch(manifest));
const serve = (mode: "cut" | "page" | "whole") =>
  HttpClient.get(`${BASE}/mode/${mode}`);
const isThere = (name: string) =>
  Files.Files.use((files) =>
    files.documents.pipe(
      Effect.flatMap((at) => files.read(`${at}SQLite/${name}`)),
      Effect.as(true),
      Effect.orElseSucceed(() => false)
    )
  );

const american: OfflineManifest = {
  bytes: 1,
  country: "us",
  delta: null,
  plainBytes: 50_000_000,
  products: MANY,
  version: AMERICAN,
};
const french = { country: "fr", products: 2, version: OLD };

/** Leaves on the phone what an earlier build of the app did. */
const seed = Effect.gen(function* () {
  const files = yield* Files.Files;
  const store = yield* KeyValueStore.KeyValueStore;
  const documents = yield* files.documents;
  yield* files.remove(`${documents}SQLite/`);
  yield* files.makeDirectory(`${documents}SQLite/`);
  yield* files
    .download({
      headers: {},
      to: `${documents}SQLite/catalog-fr.db`,
      url: `${BASE}/seed`,
    })
    .pipe(Stream.runDrain);
  yield* store.remove("gloups.catalog.country");
  yield* store.set("gloups.catalog.products", "2");
  yield* store.set("gloups.catalog.version", OLD);
});

const checks = {
  "The file of an earlier build opens": Effect.gen(function* () {
    yield* held.pipe(is(french));
    yield* nameOf(HAM).pipe(is("Jambon cuit"));
    yield* search("pate a tartiner").pipe(is(["Pâte à tartiner"]));
  }).pipe(Effect.provide(launch)),

  "A network that goes leaves it": Effect.gen(function* () {
    yield* serve("cut");
    yield* bring(american);
    yield* failed.pipe(is(true));
    yield* held.pipe(is(french));
    yield* nameOf(HAM).pipe(is("Jambon cuit"));
    yield* isThere("catalog.part").pipe(is(false));
  }).pipe(Effect.provide(launch)),

  "A page in its place leaves it": Effect.gen(function* () {
    yield* serve("page");
    yield* bring(american);
    yield* failed.pipe(is(true));
    yield* nameOf(HAM).pipe(is("Jambon cuit"));
  }).pipe(Effect.provide(launch)),

  "An app stopped on the way leaves it": Effect.gen(function* () {
    yield* serve("whole");
    yield* bring(american).pipe(
      Effect.andThen(Effect.sleep("50 millis")),
      Effect.provide(launch)
    );
    yield* nameOf(HAM).pipe(is("Jambon cuit"), Effect.provide(launch));
  }),

  "What changed is written in place": Effect.gen(function* () {
    yield* bring({
      ...american,
      country: "fr",
      delta: { bytes: 1, from: OLD },
      products: 2,
      version: NEXT,
    });
    yield* held.pipe(is({ country: "fr", products: 2, version: NEXT }));
    yield* search("jambon").pipe(is(["Jambon blanc"]));
    yield* search("tartiner").pipe(is([]));
    yield* nameOf(COLA).pipe(is("Cola"));
  }).pipe(Effect.provide(launch)),

  "Another country takes its place": Effect.gen(function* () {
    yield* serve("whole");
    const { state } = yield* OfflineCatalogue;
    yield* bring(american);
    yield* state.pipe(
      Stream.filter(({ arriving }) => (arriving?.percent ?? 0) > 0),
      Stream.runHead,
      Effect.timeout("30 seconds")
    );
    yield* held.pipe(is({ country: "us", products: MANY, version: AMERICAN }));
    yield* nameOf(COLA).pipe(is("Cola"));
    yield* nameOf(HAM).pipe(is(null));
    yield* isThere("catalog-fr.db").pipe(is(false));
  }).pipe(Effect.provide(launch)),

  "A search among many is quick": Effect.gen(function* () {
    const before = yield* Clock.currentTimeMillis;
    yield* search("tartiner numero 199999").pipe(
      is(["Pâte à tartiner numéro 199999"])
    );
    const after = yield* Clock.currentTimeMillis;
    yield* Effect.succeed(after - before < 500).pipe(is(true));
  }).pipe(Effect.provide(launch)),

  "One taken off leaves nothing": Effect.gen(function* () {
    yield* OfflineCatalogue.use(({ remove }) => remove);
    yield* held.pipe(is(null));
    yield* nameOf(COLA).pipe(is(null));
    yield* isThere("catalog-us.db").pipe(is(false));
  }).pipe(Effect.provide(launch)),
};

const Message = UiSchema.TaggedEnum({
  Ended: { line: Schema.String },
});

class Check extends Command.Service<Check>()("Check", {
  success: Message,
  stream: true,
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      Effect.context<Layer.Success<typeof phone>>(),
      (context) => () =>
        seed.pipe(
          Effect.orDie,
          Stream.fromEffectDrain,
          Stream.concat(
            Stream.fromIterable(Rec.toEntries(checks)).pipe(
              Stream.mapEffect(([name, check]) =>
                check.pipe(
                  Effect.timeout("2 minutes"),
                  Effect.matchCause({
                    onFailure: (cause) => `WRONG ${name}: ${String(cause)}`,
                    onSuccess: () => `RIGHT ${name}`,
                  })
                )
              )
            )
          ),
          Stream.concat(Stream.succeed("DONE")),
          Stream.map((line) => Message.Ended({ line })),
          Stream.provideContext(context)
        )
    )
  );
}

const App = Native.component({
  name: "App",
  model: Schema.Array(Schema.String),
  message: Message,
}).make({
  init: ($) => $.set([]).run(Check.make({})),
  update: { Ended: ($, { line }) => Arr.append($.model, line) },
  view: (h, lines) =>
    h.view
      .style({ flex: 1, gap: 12, padding: 24, paddingTop: 80 })
      .children(
        Arr.map(lines, (line) =>
          h.text.key(line).style({ fontSize: 16 }).children(line)
        )
      ),
});

NativeApp.register(
  NativeApp.mount(App, {}).pipe(
    Layer.provide(Check.layer),
    Layer.provide(phone)
  )
);
