import { GloupsUI } from "@gloups/client/GloupsUI";
import { Language } from "@gloups/domain/rules/language";
import { ProductView } from "@gloups/domain/rules/product";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as Query from "effect/ui/Query";

import { OfflineCatalogue } from "../services/OfflineCatalogue.ts";

/** With fewer found on the phone, the server is asked too. */
const ENOUGH = 5;

/** What the server and the phone's index take, whatever was pasted. */
export const LONGEST_SEARCH = 200;

/** Nothing was found here, and nobody answered. */
const SearchAway = Schema.TaggedStruct("SearchAway", {});

/**
 * The products whose name has some words. Those of the phone come at once. When
 * they are few, those of the server follow: a product missing from the
 * catalogue on the phone hides there.
 */
export class SearchNames extends Query.StreamService<SearchNames>()(
  "catalogue/SearchNames",
  {
    args: {
      text: Schema.String.check(Schema.isMaxLength(LONGEST_SEARCH)),
      language: Language,
    },
    success: Schema.Array(ProductView),
    error: SearchAway,
  }
) {
  static readonly layer = this.toLayer(
    Effect.map(
      OfflineCatalogue,
      (offline) =>
        ({ language, text }) =>
          Stream.fromEffect(offline.search(text)).pipe(
            Stream.flatMap((local) => {
              const here = Stream.succeed(local);

              if (local.length >= ENOUGH) {
                return here;
              }

              const codes = new Set(Arr.map(local, ({ barcode }) => barcode));
              const everywhere = GloupsUI.SearchProducts.get({
                input: { language, text },
              }).pipe(
                Effect.mapBoth({
                  onFailure: () => SearchAway.make({}),
                  onSuccess: (found) => [
                    ...local,
                    ...Arr.filter(found, ({ barcode }) => !codes.has(barcode)),
                  ],
                }),
                Stream.fromEffect
              );

              return Arr.isReadonlyArrayNonEmpty(local)
                ? Stream.concat(here, everywhere.pipe(Stream.ignore))
                : everywhere;
            })
          )
    )
  );
}
