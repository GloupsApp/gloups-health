import * as Effect from "effect/Effect";
import * as Query from "effect/ui/Query";

import {
  CatalogueState,
  OfflineCatalogue,
} from "../services/OfflineCatalogue.ts";

/** The catalogue on this phone, and the one on its way. */
export class CatalogueHere extends Query.StreamService<CatalogueHere>()(
  "catalogue/CatalogueHere",
  { success: CatalogueState }
) {
  static readonly layer = this.toLayer(
    Effect.map(
      OfflineCatalogue,
      ({ state }) =>
        () =>
          state
    )
  );
}
