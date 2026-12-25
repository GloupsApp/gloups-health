import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, layer } from "@effect/vitest";
import type { OfflineManifest } from "@gloups/domain/Catalogue.external";
import * as Arr from "effect/Array";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";

import { OfflineCatalogue } from "../../src/catalogue/services/OfflineCatalogue.ts";
import { ham, spread } from "./build-catalogue.ts";
import {
  american,
  type Answer,
  answers,
  brought,
  FRENCH,
  makeShelf,
  resembles,
  settled,
} from "./shelf.ts";

const lookup = (barcode: string) =>
  OfflineCatalogue.use((catalogue) => catalogue.lookup(barcode));
const search = (text: string) =>
  OfflineCatalogue.use((catalogue) => catalogue.search(text)).pipe(
    Effect.map(Arr.map(({ name }) => name))
  );

const heldFrench = { country: "fr", products: 2, version: FRENCH };
const cola = { ...ham, barcode: "0041196910759", name: "Cola" };

layer(NodeServices.layer)(
  "the catalogue of an earlier build of the app",
  (it) => {
    it.effect("opens as it is, and is French: there was no choice then", () =>
      Effect.gen(function* () {
        const phone = yield* makeShelf();
        yield* phone.holdFrench({ rows: [ham, spread] });

        yield* Effect.gen(function* () {
          yield* settled.pipe(
            resembles({
              failed: false,
              held: heldFrench,
            })
          );
          yield* lookup(ham.barcode).pipe(
            resembles({
              brand: "Synthetic Farm",
              kcalPer100: 110,
              name: "Jambon cuit",
            })
          );
        }).pipe(Effect.provide(phone.app()));

        expect(phone.asked).toStrictEqual([]);
      })
    );

    it.effect("holds nothing without a version, and answers nothing", () =>
      Effect.gen(function* () {
        const phone = yield* makeShelf();

        yield* Effect.gen(function* () {
          yield* Effect.map(settled, (now) => now.held).pipe(answers(null));
          yield* lookup(ham.barcode).pipe(answers(null));
          yield* search("jambon").pipe(answers([]));
        }).pipe(Effect.provide(phone.app()));

        yield* phone.has("catalog-fr.db").pipe(answers(false));
      })
    );
  }
);

layer(NodeServices.layer)("the country offered first", (it) => {
  it.effect(
    "is the United States on a phone set there, and France elsewhere",
    () =>
      Effect.gen(function* () {
        const phone = yield* makeShelf();
        const offered = (region: string | null) =>
          settled.pipe(
            Effect.map(({ suggested }) => suggested),
            Effect.provide(phone.app(region))
          );

        expect([
          yield* offered("US"),
          yield* offered("FR"),
          yield* offered("CA"),
          yield* offered(null),
        ]).toStrictEqual(["us", "fr", "fr", "fr"]);
      })
  );
});

layer(NodeServices.layer)("a product read from the phone", (it) => {
  it.effect("carries the verdicts of the file, and is scored with them", () =>
    Effect.gen(function* () {
      const phone = yield* makeShelf();
      yield* phone.holdFrench({ rows: [ham] });
      const product = yield* lookup(ham.barcode).pipe(
        Effect.provide(phone.app())
      );

      expect(
        Arr.map(product?.additiveFacts ?? [], ({ code, risk }) => [code, risk])
      ).toStrictEqual([
        ["e250", "high"],
        ["e301", "none"],
        // Missing from the taxonomy: no verdict, never "safe".
        ["e999", "unknown"],
      ]);
      expect(product?.additiveFacts[0]?.sourceUrl).toBe(
        "https://efsa.example.test/e250"
      );
      // A high-risk additive takes every additive point away.
      expect(product?.score?.additives).toBe(0);
      expect(Arr.map(product?.portions ?? [], ({ grams }) => grams)).toContain(
        40
      );
    })
  );

  it.effect("leaves its additives unread when the file has no verdicts", () =>
    Effect.gen(function* () {
      const phone = yield* makeShelf();
      yield* phone.holdFrench({ judged: false, rows: [ham] });
      const product = yield* lookup(ham.barcode).pipe(
        Effect.provide(phone.app())
      );

      expect(
        Arr.map(product?.additiveFacts ?? [], ({ risk }) => risk)
      ).toStrictEqual(["unread", "unread", "unread"]);
      expect(product?.score?.additives).toBeGreaterThan(0);
    })
  );

  it.effect("claims nothing for a verdict this build does not know", () =>
    Effect.gen(function* () {
      const phone = yield* makeShelf();
      yield* phone.holdFrench({ rows: [{ ...ham, additives: "e471" }] });
      const product = yield* lookup(ham.barcode).pipe(
        Effect.provide(phone.app())
      );

      expect(product?.additiveFacts).toMatchObject([
        { name: "Synthetic", risk: "unknown" },
      ]);
    })
  );

  it.effect("praises no figure that nobody declared", () =>
    Effect.gen(function* () {
      const phone = yield* makeShelf();
      yield* phone.holdFrench({ rows: [{ ...ham, fat: null, salt: null }] });
      const product = yield* lookup(ham.barcode).pipe(
        Effect.provide(phone.app())
      );

      expect(Arr.map(product?.nutrients ?? [], ({ key }) => key)).not.toContain(
        "fat"
      );
      expect(product?.saltPer100).toBeNull();
    })
  );
});

layer(NodeServices.layer)("a search on the phone", (it) => {
  const shelf = [
    ham,
    spread,
    {
      ...spread,
      barcode: "3017620422027",
      name: "Pâte à tartiner 100% noisette",
    },
  ];

  it.effect(
    "finds the names with every word, accents aside, shortest first",
    () =>
      Effect.gen(function* () {
        const phone = yield* makeShelf();
        yield* phone.holdFrench({ rows: shelf });

        yield* Effect.gen(function* () {
          // Two at once share one file.
          yield* Effect.all(
            [search("pate a tart"), search("pâte à tartiner")],
            {
              concurrency: 2,
            }
          ).pipe(
            answers([
              ["Pâte à tartiner", "Pâte à tartiner 100% noisette"],
              ["Pâte à tartiner", "Pâte à tartiner 100% noisette"],
            ])
          );
          yield* search('"jambon" *').pipe(answers(["Jambon cuit"]));
          yield* search("- %").pipe(answers([]));
        }).pipe(Effect.provide(phone.app()));
      })
  );

  it.effect("scans the names of a file without the index", () =>
    Effect.gen(function* () {
      const phone = yield* makeShelf();
      yield* phone.holdFrench({ indexed: false, rows: shelf });

      yield* Effect.gen(function* () {
        yield* search("tartiner").pipe(
          answers(["Pâte à tartiner", "Pâte à tartiner 100% noisette"])
        );
        yield* search("100%").pipe(answers(["Pâte à tartiner 100% noisette"]));
        yield* search("%").pipe(answers(["Pâte à tartiner 100% noisette"]));
      }).pipe(Effect.provide(phone.app()));
    })
  );
});

layer(NodeServices.layer)("a whole catalogue", (it) => {
  it.effect("takes the place of another country's once it has arrived", () =>
    Effect.gen(function* () {
      const phone = yield* makeShelf();
      yield* phone.holdFrench({ rows: [ham, spread] });
      const whole = yield* phone.packed({ rows: [cola] });
      phone.server.file = () => whole;

      yield* Effect.gen(function* () {
        // The one in use is open, and closed before it goes.
        yield* lookup(ham.barcode);
        yield* brought(american).pipe(
          resembles({
            arriving: null,
            failed: false,
            held: {
              country: "us",
              products: 812_000,
              version: american.version,
            },
          })
        );
        yield* lookup(cola.barcode).pipe(resembles({ name: "Cola" }));
        yield* lookup(ham.barcode).pipe(answers(null));
      }).pipe(Effect.provide(phone.app()));

      expect(phone.asked).toStrictEqual([
        {
          headers: { authorization: "Bearer synthetic" },
          url: "https://api.example.test/catalog/offline/catalog.sqlite?country=us",
        },
      ]);
      yield* Effect.forEach(
        ["catalog-us.db", "catalog-fr.db", "catalog.part"],
        (name) => phone.has(name),
        { concurrency: 1 }
      ).pipe(answers([true, false, false]));
      // And at the next launch.
      const later = yield* settled.pipe(Effect.provide(phone.app()));
      expect(later.held?.country).toBe("us");
    })
  );

  it.effect.each<{ readonly when: string; readonly answer: Answer }>([
    { answer: "cut", when: "the network goes" },
    { answer: { body: "Down", status: 503 }, when: "the server fails" },
    {
      answer: { body: "<html>Hotel</html>", status: 200 },
      when: "a page answers in its place",
    },
  ])("leaves the old one when $when", ({ answer }) =>
    Effect.gen(function* () {
      const phone = yield* makeShelf();
      yield* phone.holdFrench({ rows: [ham, spread] });
      phone.server.file = () => answer;

      yield* Effect.gen(function* () {
        yield* brought(american).pipe(
          resembles({
            arriving: null,
            failed: true,
            held: heldFrench,
          })
        );
        yield* lookup(ham.barcode).pipe(resembles({ kcalPer100: 110 }));
      }).pipe(Effect.provide(phone.app()));

      yield* phone.has("catalog.part").pipe(answers(false));
      yield* phone.store.get("gloups.catalog.version").pipe(answers(FRENCH));
    })
  );

  it.effect("leaves the old one when it holds no product", () =>
    Effect.gen(function* () {
      const phone = yield* makeShelf();
      yield* phone.holdFrench({ rows: [ham, spread] });
      const whole = yield* phone.packed({ rows: [] });
      phone.server.file = () => whole;
      const after = yield* brought(american).pipe(Effect.provide(phone.app()));

      expect(after).toMatchObject({ failed: true, held: heldFrench });
    })
  );

  it.effect("leaves the old one when the app stops on the way", () =>
    Effect.gen(function* () {
      const phone = yield* makeShelf();
      yield* phone.holdFrench({ rows: [ham, spread] });
      phone.server.until = Effect.never;
      yield* OfflineCatalogue.use(({ fetch }) => fetch(american)).pipe(
        Effect.provide(phone.app())
      );
      const after = yield* Effect.all([settled, lookup(ham.barcode)], {
        concurrency: 1,
      }).pipe(Effect.provide(phone.app()));

      expect(after).toMatchObject([
        { failed: false, held: heldFrench },
        { name: "Jambon cuit" },
      ]);
    })
  );

  it.effect("tells how far it is, from the size its build gave", () =>
    Effect.gen(function* () {
      const phone = yield* makeShelf();
      const whole = yield* phone.packed({ rows: [cola] });
      phone.server.file = () => whole;
      phone.server.pieces = [10, 12, 505, 5000];
      const arrived = yield* Deferred.make<void>();
      phone.server.until = Deferred.await(arrived);

      yield* Effect.gen(function* () {
        const { fetch, state } = yield* OfflineCatalogue;
        yield* fetch({ ...american, plainBytes: 1000 });
        const last = yield* state.pipe(
          Stream.map(({ arriving }) => arriving?.percent ?? null),
          Stream.filter((percent) => percent === 100),
          Stream.runHead
        );
        expect(last).toMatchObject({ value: 100 });
        // A second yes, while it comes, asks for nothing more.
        yield* fetch(american);
        yield* Deferred.succeed(arrived, undefined);
        yield* Effect.map(settled, (now) => now.held?.country).pipe(
          answers("us")
        );
      }).pipe(Effect.provide(phone.app()));

      expect(phone.asked).toHaveLength(1);
    })
  );
});

layer(NodeServices.layer)("what changed since the build held", (it) => {
  const next: OfflineManifest = {
    bytes: 42_483_996,
    country: "fr",
    delta: { bytes: 120, from: FRENCH },
    products: 2,
    version: "2026-10-13T13:15:46.049Z",
  };
  const changes = {
    deleted: [spread.barcode],
    from: FRENCH,
    to: next.version,
    upserts: [{ ...ham, kcal: 120, name: "Jambon blanc" }, cola],
  };
  const answering = Effect.fnUntraced(function* (said: object) {
    const phone = yield* makeShelf();
    yield* phone.holdFrench({ rows: [ham, spread] });
    const body = yield* Schema.encodeEffect(
      Schema.fromJsonString(Schema.Unknown)
    )(said);
    phone.server.changes = () => ({ body, status: 200 });

    return phone;
  });

  it.effect("is written in place, the index and the pictures with it", () =>
    Effect.gen(function* () {
      const phone = yield* answering(changes);

      yield* Effect.gen(function* () {
        yield* lookup(ham.barcode);
        yield* brought(next).pipe(
          resembles({
            failed: false,
            held: { country: "fr", products: 2, version: next.version },
          })
        );
        yield* lookup(ham.barcode).pipe(
          resembles({
            imageUrl: ham.image,
            kcalPer100: 120,
          })
        );
        yield* search("jambon").pipe(answers(["Jambon blanc"]));
        yield* search("cola").pipe(answers(["Cola"]));
        yield* search("tartiner").pipe(answers([]));
      }).pipe(Effect.provide(phone.app()));

      expect(phone.asked).toMatchObject([
        {
          headers: { authorization: "Bearer synthetic" },
          url: "https://api.example.test/catalog/offline/delta.json",
        },
      ]);
    })
  );

  it.effect.each<{ readonly when: string; readonly said: object }>([
    {
      said: { from: "2026-08-01T00:00:00.000Z" },
      when: "is from another build",
    },
    {
      said: { to: "2026-12-01T00:00:00.000Z" },
      when: "leads to another build",
    },
    { said: { upserts: [{ barcode: 1 }] }, when: "has a row nobody can read" },
    { said: { upserts: [cola, cola] }, when: "breaks half way" },
  ])("gives way to the whole file when it $when", ({ said }) =>
    Effect.gen(function* () {
      const phone = yield* answering({ ...changes, ...said });

      yield* Effect.gen(function* () {
        // The whole file does not come either, so the old one is all there.
        yield* brought(next).pipe(
          resembles({
            failed: true,
            held: heldFrench,
          })
        );
        yield* search("tartiner").pipe(answers(["Pâte à tartiner"]));
        yield* lookup(cola.barcode).pipe(answers(null));
        yield* lookup(ham.barcode).pipe(resembles({ kcalPer100: 110 }));
      }).pipe(Effect.provide(phone.app()));

      expect(phone.asked).toHaveLength(2);
    })
  );

  it.effect.each<{
    readonly when: string;
    readonly manifest: OfflineManifest;
  }>([
    {
      manifest: { ...next, delta: { bytes: 1, from: "1" } },
      when: "the build is another one",
    },
    {
      manifest: { ...next, country: "us" },
      when: "the country is another one",
    },
    { manifest: { ...next, delta: null }, when: "there is none" },
  ])("is not asked for when $when", ({ manifest }) =>
    Effect.gen(function* () {
      const phone = yield* answering(changes);
      yield* brought(manifest).pipe(Effect.provide(phone.app()));

      expect(Arr.map(phone.asked, ({ url }) => url)).toStrictEqual([
        `https://api.example.test/catalog/offline/catalog.sqlite?country=${manifest.country}`,
      ]);
    })
  );
});

layer(NodeServices.layer)("a catalogue taken off the phone", (it) => {
  it.effect("leaves no file, no key and no answer", () =>
    Effect.gen(function* () {
      const phone = yield* makeShelf();
      yield* phone.holdFrench({ rows: [ham] });

      yield* Effect.gen(function* () {
        const { remove } = yield* OfflineCatalogue;
        yield* lookup(ham.barcode);
        yield* remove;
        yield* Effect.map(settled, (now) => now.held).pipe(answers(null));
        yield* lookup(ham.barcode).pipe(answers(null));
      }).pipe(Effect.provide(phone.app()));

      yield* phone.has("catalog-fr.db").pipe(answers(false));
      yield* phone.store.get("gloups.catalog.version").pipe(answers(undefined));
    })
  );
});
