// The products' pages on a phone someone is signed in on: the whole journal in
// this process, a real SQLite, and the screens one over the other.
import * as Domain from "@alchemy.run/domain";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Native from "@effect/ui-native/Native";
import * as NativeRouter from "@effect/ui-native/NativeRouter";
import { TestDevice } from "@effect/ui-native/testing";
import { Outbox } from "@gloups/client/Outbox";
import { shownDay, shownShopping } from "@gloups/client/overlay";
import {
  Catalogue,
  CatalogueUnavailable,
  type OfflineManifest,
} from "@gloups/domain/Catalogue.external";
import { CurrentPerson } from "@gloups/domain/CurrentPerson.context";
import { Gloups, GloupsHandlers } from "@gloups/domain/Gloups.model";
import { GloupsApi } from "@gloups/domain/GloupsApi.api";
import {
  type BetterProduct,
  fromEntry,
  type Product,
} from "@gloups/domain/rules/product";
import { Session } from "@gloups/domain/Session.middleware";
import { Silence } from "@gloups/domain/testing/silence";
import { eventually } from "@gloups/domain/testing/turns";
import { Throttle } from "@gloups/domain/Throttle.middleware";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import * as Layer from "effect/Layer";
import * as Match from "effect/Match";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";
import * as TestClock from "effect/testing/TestClock";
import * as Component from "effect/ui/Component";
import * as Router from "effect/ui/Router";
import * as RouterStack from "effect/ui/RouterStack";
import { Play, TestHost } from "effect/ui/testing";
import * as UiSchema from "effect/ui/UiSchema";
import { vi } from "vitest";

import {
  Ambient,
  AmbientLive,
  type Surroundings,
} from "../../src/ambient/components/Ambient.ts";
import { ScanSession } from "../../src/ambient/components/ScanSession.ts";
import * as Products from "../../src/catalogue/layer.ts";
import { ToastHost } from "../../src/kit/ToastHost.ts";
import { Toasts } from "../../src/kit/Toasts.ts";
import { LogKnownLive } from "../../src/meals/log-known.ts";
import * as Haptics from "../../src/native/services/Haptics.ts";
import * as SystemBackground from "../../src/native/services/SystemBackground.ts";
import { NutrientPage } from "../../src/pages/nutrient.ts";
import { ProductPage } from "../../src/pages/product.ts";
import { ProductsPage } from "../../src/pages/products.ts";
import { ScannerPage } from "../../src/pages/scanner.ts";
import { SessionPage } from "../../src/pages/session.ts";
import { OfflinePage } from "../../src/pages/settings/offline.ts";
import { AppRoute } from "../../src/routes.ts";
import { SignedIn } from "../../src/session/components/SignedIn.ts";
import { labelled } from "../kit/bench.ts";
import { makePhone, monday, now, sam } from "../sync/journal.ts";
import { exact, makeShelf } from "./shelf.ts";

/** A product only the server knows. */
export const skyr: Product = {
  ...fromEntry({
    additives: null,
    allergens: "milk",
    barcode: "3033710065967",
    brand: "Synthetic Dairy",
    canonicalId: null,
    carb: 4,
    fat: 0.2,
    fiber: null,
    grade: "a",
    imageUrl: "https://images.example.test/skyr.200.jpg",
    kcal: 64,
    name: "Skyr nature",
    nova: 1,
    organic: false,
    packageG: null,
    protein: 11,
    salt: 0.1,
    satFat: 0.1,
    scans: null,
    servingG: 150,
    sugars: 4,
  }),
  categories: ["en:yogurts"],
  nameEn: "Plain skyr",
};

/** What the server knows, and how it answers. */
export interface Shop {
  readonly products: Product[];
  better: readonly BetterProduct[];
  manifest: (country: string) => OfflineManifest | null;
  /** The source of products does not answer. */
  away: boolean;
}

const catalogue = (shop: Shop) =>
  Catalogue.toLayer(
    Effect.succeed({
      additives: ({ codes }) => Effect.succeed({ known: [], unread: codes }),
      alternatives: () => Effect.succeed(shop.better),
      entry: () => Effect.succeed(null),
      fetchProduct: ({ barcode }) =>
        Effect.suspend(() =>
          shop.away
            ? CatalogueUnavailable.make()
            : Effect.succeed(
                Arr.findFirst(
                  shop.products,
                  (one) => one.barcode === barcode
                ).pipe(Option.getOrNull)
              )
        ),
      manifest: ({ country }) => Effect.sync(() => shop.manifest(country)),
      product: () => Effect.succeed(null),
      saveProduct: () => Effect.void,
      search: ({ text }) =>
        Effect.sync(() =>
          Arr.map(
            Arr.filter(shop.products, ({ name }) =>
              Str.includes(Str.toLowerCase(name), Str.toLowerCase(text))
            ),
            (one) => ({
              additives: null,
              allergens: null,
              barcode: one.barcode,
              brand: one.brand,
              canonicalId: null,
              carb: one.carbPer100,
              fat: one.fatPer100,
              fiber: one.fiberPer100,
              grade: one.nutriscoreGrade,
              imageUrl: one.imageUrl,
              kcal: one.kcalPer100,
              name: one.name,
              nova: one.novaGroup,
              organic: one.organic,
              packageG: one.packageG,
              protein: one.proteinPer100,
              salt: one.saltPer100,
              satFat: one.satFatPer100,
              scans: null,
              servingG: one.servingG,
              sugars: one.sugarsPer100,
            })
          )
        ),
    })
  );

const server = (shop: Shop) =>
  GloupsApi.layerClientInProcess.pipe(
    Layer.provide([
      Layer.succeed(Session, (effect) =>
        Effect.provideService(effect, CurrentPerson, { personId: sam })
      ),
      Layer.succeed(Throttle, (effect) => effect),
    ]),
    Layer.provideMerge(Gloups.layer(GloupsHandlers)),
    Layer.provide([Domain.InMemory, Layer.mergeAll(Silence, catalogue(shop))])
  );

const home: Surroundings = {
  hairline: 0.5,
  hours24: false,
  largeText: false,
  insets: { bottom: 34, left: 0, right: 0, top: 47 },
  language: "en",
  locale: "en-US",
  os: "ios",
  reduceMotion: true,
  reduceTransparency: false,
  scheme: "light",
};

const Message = UiSchema.TaggedEnum({
  Navigated: { navigation: RouterStack.Navigation(AppRoute) },
});

/** The screens as the shell keeps them, each under its address. */
const Screens = Native.component({
  name: "Screens",
  props: Schema.Struct({ stack: RouterStack.Stack(AppRoute) }),
  model: Schema.Struct({ stack: RouterStack.Stack(AppRoute) }),
  message: Message,
}).make({
  init: ($) => ({ stack: $.props.stack }),
  update: {
    Navigated: ($, { navigation }) =>
      $.evolve({
        stack: (stack) => RouterStack.follow(AppRoute, stack, navigation),
      }),
  },
  subscriptions: ({ model }) => [
    RouterStack.subscription(AppRoute, model.stack, (navigation) =>
      Message.Navigated({ navigation })
    ),
  ],
  view: (h, { stack }) =>
    h.view.children(
      Arr.map(stack, ({ id, route }) =>
        h.view
          .key(String(id))
          .prop("testID", AppRoute.print(route))
          .children(
            Match.value(route).pipe(
              Match.tags({
                Nutrient: ({ params }) => NutrientPage(h, { props: params }),
                Offline: () => OfflinePage(h, {}),
                Product: ({ search }) => ProductPage(h, { props: search }),
                Products: () => ProductsPage(h, {}),
                Scanner: ({ search }) =>
                  ScannerPage(h, {
                    props: {
                      ...search,
                      covered: id !== Arr.lastNonEmpty(stack).id,
                    },
                  }),
                Session: () => SessionPage(h, {}),
              }),
              Match.orElse(() => null)
            )
          )
      ),
      ToastHost(h, {})
    ),
});

/** What the person allows, and what the phone then answers. */
export interface Camera {
  /** How often the system asked. */
  asked: number;
  granted: boolean;
  canAskAgain: boolean;
  /** What a question changes it to. */
  answer: boolean;
  /** Puts the question on the screen, until it is answered. */
  shows: Effect.Effect<void>;
}

const cameraModule = (camera: Camera) => ({
  getCameraPermissionsAsync: () => Promise.resolve({ ...camera }),
  requestCameraPermissionsAsync: () => {
    camera.asked += 1;

    return camera.shows.pipe(
      Effect.map(() => {
        camera.granted = camera.answer;

        return { ...camera };
      }),
      Effect.runPromise
    );
  },
});

/** A phone in the aisle of a shop. */
export const makeAisle = Effect.fnUntraced(function* (
  around: Partial<Surroundings> = {}
) {
  const camera: Camera = {
    answer: true,
    asked: 0,
    canAskAgain: true,
    granted: true,
    shows: Effect.void,
  };
  vi.stubGlobal("expo", { modules: { ExpoCamera: cameraModule(camera) } });
  yield* Effect.addFinalizer(() => Effect.sync(() => vi.unstubAllGlobals()));
  yield* TestClock.setTime(now);
  const shelf = yield* makeShelf();
  const phone = yield* makePhone;
  const played: Haptics.Haptic[] = [];
  const pictures: { answer: () => Response } = {
    answer: () => new Response(new Uint8Array([255, 216, 255])),
  };
  const shop: Shop = {
    away: false,
    better: [],
    manifest: () => null,
    products: [skyr],
  };

  const http = Layer.succeed(
    HttpClient.HttpClient,
    HttpClient.make((request, _url, _signal, fiber) =>
      Effect.sync(() =>
        HttpClientResponse.fromWeb(request, exact(pictures.answer())(fiber))
      )
    )
  );
  const native = Layer.mergeAll(
    Haptics.layerTest(played),
    NativeRouter.layer({ routes: AppRoute }),
    SystemBackground.layerTest(),
    http
  );
  const layers = yield* Layer.merge(Products.layer, LogKnownLive).pipe(
    Layer.provideMerge(phone.app()),
    Layer.provideMerge(server(shop)),
    Layer.provideMerge(shelf.app()),
    Layer.provideMerge(native),
    Layer.build,
    Effect.cached
  );

  /** Starts the app, with this screen over the tabs. */
  const open = Effect.fnUntraced(function* (route: AppRoute) {
    const context = yield* layers;
    const App = Component.provide(Screens, [
      AmbientLive,
      { provider: Ambient, props: () => ({ initial: { ...home, ...around } }) },
      { provider: SignedIn, props: () => ({ person: sam }) },
      ScanSession,
      Toasts,
    ]);
    const play = yield* Play.make(App, RouterStack.props(AppRoute)).pipe(
      Effect.provide(context)
    );
    const go = (to: AppRoute) =>
      Effect.andThen(
        Router.Router.use((router) => router.push(to)).pipe(
          Effect.provide(context)
        ),
        TestHost.settle
      );
    yield* go(route);

    return { go, play };
  });

  const outbox = Effect.flatMap(layers, (context) =>
    Outbox.use(({ current }) => current).pipe(Effect.provide(context))
  );
  /** What the phone shows of the day, and of the list, from what it wrote. */
  const eaten = Effect.map(outbox, ({ entries }) =>
    shownDay({ day: monday, entries, sheet: Option.none() })
  );
  const list = Effect.map(outbox, ({ entries }) =>
    shownShopping({ entries, person: sam, sheet: Option.none() })
  );

  return {
    camera,
    device: yield* TestDevice.TestDevice,
    eaten,
    list,
    open,
    phone,
    pictures,
    played,
    shelf,
    shop,
  };
});

export const aislePhoneOn = (os: "android" | "ios") =>
  Layer.mergeAll(NodeServices.layer, TestDevice.layer(os)).pipe(
    Layer.provideMerge(TestHost.layer())
  );
export const aislePhone = aislePhoneOn("ios");

type Fires = Pick<Play.Play<never, never, never, never>, "fire">;

/** Presses what a screen reader calls this. */
export const press = (play: Fires) => (label: string) =>
  play.fire(labelled(label), "press", { x: 0, y: 0 });

/**
 * Tries a check again until it holds: the journal answers when it can. The
 * screen is only drawn again as it settles.
 */
export const soon = <A, E, R>(check: Effect.Effect<A, E, R>) =>
  TestHost.settle.pipe(Effect.andThen(check), eventually);
