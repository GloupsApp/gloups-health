import { ResponseType } from "@effect/ui-native/NativeHttpClient";
import { GloupsUI } from "@gloups/client/GloupsUI";
import { Outbox } from "@gloups/client/Outbox";
import { PhotoFiles, photoKey } from "@gloups/client/photos";
import { Draft } from "@gloups/client/Write";
import { EdgeApi, PHOTO_MAX_BYTES } from "@gloups/contracts";
import {
  OfflineCountry,
  OfflineManifest,
} from "@gloups/domain/Catalogue.external";
import { dayOf } from "@gloups/domain/Day/Day.id";
import { PersonId } from "@gloups/domain/Person.id";
import { dayKey } from "@gloups/domain/rules/calendar";
import { Language } from "@gloups/domain/rules/language";
import { MealType } from "@gloups/domain/rules/meal";
import { productPortion, ProductView } from "@gloups/domain/rules/product";
import { mealTypeAt } from "@gloups/domain/rules/slot";
import * as Clock from "effect/Clock";
import { uuidV4Unsafe } from "effect/crypto/SecureRandom";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as HttpApiClient from "effect/http-api/HttpApiClient";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";
import * as Struct from "effect/Struct";
import * as Command from "effect/ui/Command";
import * as Router from "effect/ui/Router";

import { ScannedProduct } from "#ambient/components/ScanSession";
import { ToastEffect } from "#kit/Toasts";
import { Files } from "#native/services/Files";
import { Haptics } from "#native/services/Haptics";
import { phoneZone } from "#sync/moments";
import { keepPhoto } from "#sync/WaitingPhotos";

import { expo } from "../../app.json";
import { AppRoute } from "../routes.ts";
import { pictureOf } from "./product.ts";
import { ReadProduct } from "./queries/ReadProduct.ts";
import { OfflineCatalogue } from "./services/OfflineCatalogue.ts";

const newId = Effect.sync(() => uuidV4Unsafe());

/** Lets the hand feel how something ended. */
export class Feel extends Command.Service<Feel>()("catalogue/Feel", {
  args: { how: Schema.Literals(["success", "warning"]) },
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      Haptics,
      ({ play }) =>
        ({ how }) =>
          play(how)
    )
  );
}

/** Closes every screen over the tabs. The one that asks goes too, so it runs to its end. */
export class CloseAll extends Command.Service<CloseAll>()(
  "catalogue/CloseAll",
  {}
) {
  static readonly layer = this.toLayer(
    Effect.map(Router.Router, (router) =>
      Effect.fnUntraced(function* () {
        while (router.location().index > 0) {
          const outcome = yield* router.back;

          if (outcome === "blocked") {
            return;
          }
        }
      }, Effect.uninterruptible)
    )
  );
}

/** Closes a screen for the scanner below it, or opens one in its place. */
export class BackToScanner extends Command.Service<BackToScanner>()(
  "catalogue/BackToScanner",
  {}
) {
  static readonly layer = this.toLayer(
    Effect.map(Router.Router, (router) =>
      Effect.fnUntraced(function* () {
        yield* router.back;
        const below = yield* Router.currentRoute(AppRoute).pipe(
          Effect.provideService(Router.Router, router)
        );

        if (!AppRoute.isAnyOf(["Scanner"])(below)) {
          yield* router.push(AppRoute.Scanner());
        }
      }, Effect.uninterruptible)
    )
  );
}

/** What the catalogue of a country is now. Null when there is none, or nobody answers. */
export class HearOf extends Command.Service<HearOf>()("catalogue/HearOf", {
  args: { country: OfflineCountry },
  success: Schema.NullOr(OfflineManifest),
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      GloupsUI.OfflineManifest,
      (ask) =>
        ({ country }) =>
          ask({ input: { country } }).pipe(Effect.orElseSucceed(() => null))
    )
  );
}

/** Brings a catalogue. It goes on once the page that asked is closed. */
export class FetchCatalogue extends Command.Service<FetchCatalogue>()(
  "catalogue/FetchCatalogue",
  { args: { manifest: OfflineManifest } }
) {
  static readonly layer = this.toLayer(
    Effect.map(
      OfflineCatalogue,
      ({ fetch }) =>
        ({ manifest }) =>
          fetch(manifest)
    )
  );
}

export class RemoveCatalogue extends Command.Service<RemoveCatalogue>()(
  "catalogue/RemoveCatalogue",
  {}
) {
  static readonly layer = this.toLayer(
    Effect.map(
      OfflineCatalogue,
      ({ remove }) =>
        () =>
          remove
    )
  );
}

const scanned = (product: ProductView): ScannedProduct =>
  Struct.pick(product, Struct.keys(ScannedProduct.fields));

/** Finds the product behind a barcode, as the pile of a scanning session keeps it. */
export class LookUp extends Command.Service<LookUp>()("catalogue/LookUp", {
  args: { barcode: Schema.String, language: Language },
  success: ScannedProduct,
  error: ReadProduct.error,
}) {
  static readonly layer = this.toLayer(
    // Through the cache: the page of a product just scanned shows it at once.
    Effect.map(
      Effect.context<ReadProduct>(),
      (context) => (args) =>
        ReadProduct.get(args).pipe(
          Effect.map(scanned),
          Effect.provideContext(context)
        )
    )
  );
}

const decodeDraft = Schema.decodeOption(Draft);

/** Keeps a write under an id of its own. False when no command takes it, or the phone could not. */
const keepIn = (outbox: Outbox["Service"]) =>
  Effect.fnUntraced(
    function* (draft: typeof Draft.Encoded) {
      const commandId = yield* newId;
      const kept = yield* Effect.fromOption(decodeDraft(draft));
      yield* outbox.add(kept, commandId);

      return true;
    },
    Effect.orElseSucceed(() => false)
  );

/** The longest line the shopping list takes. */
const LINE = 80;

/**
 * Ticks the line of the list a product answers, or adds a line for it when
 * there is none. False when the phone could not keep that.
 */
export class TakeOffList extends Command.Service<TakeOffList>()(
  "catalogue/TakeOffList",
  {
    args: {
      person: PersonId,
      name: Schema.String,
      itemId: Schema.NullOr(Schema.String),
    },
    success: Schema.Boolean,
  }
) {
  static readonly layer = this.toLayer(
    Effect.map(Outbox, (outbox) =>
      Effect.fnUntraced(function* ({ itemId, name, person }) {
        const added = yield* newId;

        return yield* keepIn(outbox)({
          write:
            itemId === null
              ? {
                  _tag: "AddShoppingItem",
                  itemId: added,
                  name: Str.slice(name, 0, LINE),
                  person,
                  quantity: null,
                }
              : { _tag: "CheckShoppingItem", checked: true, itemId, person },
        });
      })
    )
  );
}

/** The longest name a meal and its foods take. */
const NAME = 200;

/** How long a meal waits for the picture of its packaging. It does without. */
const PICTURE_WITHIN = "3 seconds";

const Eating = Schema.Struct({
  person: PersonId,
  product: ProductView,
  grams: Schema.Finite,
});

/** What the journal has of a product just eaten. */
export const Eaten = Schema.Struct({
  mealType: MealType,
  kcal: Schema.Int,
  undo: ToastEffect,
});

/**
 * Logs a portion of a product as a meal eaten now, with the picture of its
 * packaging when it comes in time. Null when the phone could not keep it.
 */
export class LogProduct extends Command.Service<LogProduct>()(
  "catalogue/LogProduct",
  {
    args: Eating,
    success: Schema.NullOr(Eaten),
  }
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const keep = yield* Effect.map(Outbox, keepIn);
      const scope = yield* Effect.scope;
      const photos = yield* PhotoFiles;
      const context = yield* Effect.context<Files>();
      const { catalogue } = yield* HttpApiClient.make(EdgeApi, {
        baseUrl: expo.extra.apiUrl,
      });

      const pictureBytes = (product: ProductView) =>
        pictureOf(product) === null
          ? Effect.succeedNone
          : catalogue
              .image({ params: { code: product.barcode }, query: {} })
              .pipe(
                Effect.flatMap(Stream.mkUint8Array),
                // By default a phone hands over text, and refuses a picture.
                Effect.provideService(ResponseType, "binary"),
                Effect.timeout(PICTURE_WITHIN),
                // The server would refuse another one, and the meal with it.
                Effect.map(
                  Option.liftPredicate(
                    ({ length }) => length > 0 && length <= PHOTO_MAX_BYTES
                  )
                ),
                Effect.orElseSucceed(() => Option.none<Uint8Array>())
              );

      /** Keeps the picture for the outbox, under the name of a file. */
      const keepPicture = Effect.fnUntraced(
        function* (product: ProductView, mealId: string) {
          const picture = yield* pictureBytes(product);

          if (Option.isNone(picture)) {
            return Option.none<string>();
          }

          const file = `${mealId}.jpg`;
          yield* keepPhoto(file, { bytes: picture.value });

          return Option.some(file);
        },
        Effect.orElseSucceed(() => Option.none<string>()),
        Effect.provideContext(context)
      );

      const log = Effect.fnUntraced(function* ({
        grams,
        person,
        product,
      }: typeof Eating.Type) {
        const now = yield* Clock.currentTimeMillis;
        const zone = yield* phoneZone;
        const mealId = yield* newId;
        const day = dayOf(person, dayKey(now, zone));
        const mealType = mealTypeAt(now, zone);
        const food = productPortion(product, grams);
        const photo = yield* keepPicture(product, mealId);
        const kept = yield* keep({
          ...Option.match(photo, {
            onNone: () => ({}),
            onSome: (file) => ({ photo: file }),
          }),
          write: {
            _tag: "LogMeal",
            day,
            eatenAt: now,
            items: [{ ...food, name: Str.slice(food.name, 0, NAME) }],
            mealId,
            mealType,
            photos: Option.match(photo, {
              onNone: () => [],
              onSome: () => [photoKey({ day, mealId, position: 0 })],
            }),
            source: "barcode",
            spread: 0,
            title: Str.slice(product.name, 0, NAME),
          },
        });

        if (!kept) {
          yield* Option.match(photo, {
            onNone: () => Effect.void,
            onSome: photos.remove,
          });

          return null;
        }

        return {
          kcal: food.portion.kcal,
          mealType,
          undo: Effect.asVoid(
            keep({ write: { _tag: "RemoveMeal", day, mealId } })
          ),
        };
      });

      return (eating) =>
        log(eating).pipe(
          // It was asked for: it ends even if its page is closed meanwhile.
          Effect.forkIn(scope),
          Effect.flatMap(Fiber.join)
        );
    })
  );
}

export const layer = Layer.mergeAll(
  BackToScanner.layer,
  CloseAll.layer,
  Feel.layer,
  FetchCatalogue.layer,
  HearOf.layer,
  LogProduct.layer,
  LookUp.layer,
  RemoveCatalogue.layer,
  TakeOffList.layer
);
