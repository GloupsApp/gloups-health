import { GloupsUI } from "@gloups/client/GloupsUI";
import { newId, NotKept, notKept, Outbox } from "@gloups/client/Outbox";
import {
  OfflineCountry,
  OfflineManifest,
} from "@gloups/domain/Catalogue.external";
import { AddShoppingItem } from "@gloups/domain/Kitchen/AddShoppingItem.command";
import { CheckShoppingItem } from "@gloups/domain/Kitchen/CheckShoppingItem.command";
import { PersonId } from "@gloups/domain/Person.id";
import { Language } from "@gloups/domain/rules/language";
import type { ProductView } from "@gloups/domain/rules/product";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";
import * as Struct from "effect/Struct";
import * as Command from "effect/ui/Command";
import * as Router from "effect/ui/Router";

import { ScannedProduct } from "#ambient/components/ScanSession";
import { Haptics } from "#native/services/Haptics";

import { AppRoute } from "../routes.ts";
import { ReadProduct } from "./queries/ReadProduct.ts";
import { OfflineCatalogue } from "./services/OfflineCatalogue.ts";

/** Lets the hand feel how something ended. */
export class Feel extends Command.Service<Feel>()("catalogue/Feel", {
  args: { how: Schema.Literals(["success", "warning"]) },
}) {}

const FeelLive = Feel.toLayer(
  Effect.map(
    Haptics,
    ({ play }) =>
      ({ how }) =>
        play(how)
  )
);

/** Closes every screen over the tabs. The one that asks goes too, so it runs to its end. */
export class CloseAll extends Command.Service<CloseAll>()(
  "catalogue/CloseAll",
  {}
) {}

const CloseAllLive = CloseAll.toLayer(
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

/** Closes a screen for the scanner below it, or opens one in its place. */
export class BackToScanner extends Command.Service<BackToScanner>()(
  "catalogue/BackToScanner",
  {}
) {}

const BackToScannerLive = BackToScanner.toLayer(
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

/** What the catalogue of a country is now. Null when there is none, or nobody answers. */
export class HearOf extends Command.Service<HearOf>()("catalogue/HearOf", {
  args: { country: OfflineCountry },
  success: Schema.NullOr(OfflineManifest),
}) {}

const HearOfLive = HearOf.toLayer(
  Effect.map(
    GloupsUI.OfflineManifest,
    (ask) =>
      ({ country }) =>
        ask({ input: { country } }).pipe(Effect.orElseSucceed(() => null))
  )
);

/** Brings a catalogue. It goes on once the page that asked is closed. */
export class FetchCatalogue extends Command.Service<FetchCatalogue>()(
  "catalogue/FetchCatalogue",
  { args: { manifest: OfflineManifest } }
) {}

const FetchCatalogueLive = FetchCatalogue.toLayer(
  Effect.map(
    OfflineCatalogue,
    ({ fetch }) =>
      ({ manifest }) =>
        fetch(manifest)
  )
);

export class RemoveCatalogue extends Command.Service<RemoveCatalogue>()(
  "catalogue/RemoveCatalogue",
  {}
) {}

const RemoveCatalogueLive = RemoveCatalogue.toLayer(
  Effect.map(
    OfflineCatalogue,
    ({ remove }) =>
      () =>
        remove
  )
);

const scanned = (product: ProductView): ScannedProduct =>
  Struct.pick(product, Struct.keys(ScannedProduct.fields));

/** Finds the product behind a barcode, as the pile of a scanning session keeps it. */
export class LookUp extends Command.Service<LookUp>()("catalogue/LookUp", {
  args: { barcode: Schema.String, language: Language },
  success: ScannedProduct,
  error: ReadProduct.error,
}) {}

const LookUpLive = LookUp.toLayer(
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

/** The longest line the shopping list takes. */
const LINE = 80;

/**
 * Ticks the line of the list a product answers, or adds a line for it when
 * there is none.
 */
export class TakeOffList extends Command.Service<TakeOffList>()(
  "catalogue/TakeOffList",
  {
    args: {
      person: PersonId,
      name: Schema.String,
      itemId: Schema.NullOr(Schema.String),
    },
    error: NotKept,
    success: Schema.Void,
  }
) {}

const TakeOffListLive = TakeOffList.toLayer(
  Effect.map(Outbox, ({ add }) =>
    Effect.fnUntraced(
      function* ({ itemId, name, person }) {
        const added = yield* newId;
        const write = yield* itemId === null
          ? AddShoppingItem.makeEffect({
              itemId: added,
              name: Str.slice(name, 0, LINE),
              person,
              quantity: null,
            })
          : CheckShoppingItem.makeEffect({ checked: true, itemId, person });
        yield* add({ write });
      },
      Effect.mapError(() => notKept)
    )
  )
);

export const layer = Layer.mergeAll(
  BackToScannerLive,
  CloseAllLive,
  FeelLive,
  FetchCatalogueLive,
  HearOfLive,
  LookUpLive,
  RemoveCatalogueLive,
  TakeOffListLive
);
