import * as Layer from "effect/Layer";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";

import * as Commands from "./commands.ts";
import { CatalogueHere } from "./queries/CatalogueHere.ts";
import { ReadProduct } from "./queries/ReadProduct.ts";
import { SearchNames } from "./queries/SearchNames.ts";

/**
 * All the products' pages read and write, for whoever is signed in. Provide it
 * over their `signedIn` Layer, and over `OfflineCatalogue.layer`, which outlives
 * them: the catalogue on the phone is nobody's.
 */
export const layer = Commands.layer.pipe(
  Layer.provideMerge(
    Layer.mergeAll(
      AtomRegistry.layer,
      CatalogueHere.layer,
      ReadProduct.layer,
      SearchNames.layer
    )
  )
);
