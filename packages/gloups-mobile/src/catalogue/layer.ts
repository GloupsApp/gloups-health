import * as Layer from "effect/Layer";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";

import * as Commands from "./commands.ts";
import { CatalogueHereLive } from "./queries/CatalogueHere.ts";
import { ReadProductLive } from "./queries/ReadProduct.ts";
import { SearchNamesLive } from "./queries/SearchNames.ts";

/**
 * All the products' pages read and write, for whoever is signed in. Provide it
 * over their `keptFor` Layer, and over `offlineCatalogueLive`, which outlives
 * them: the catalogue on the phone is nobody's.
 */
export const layer = Commands.layer.pipe(
  Layer.provideMerge(
    Layer.mergeAll(
      AtomRegistry.layer,
      CatalogueHereLive,
      ReadProductLive,
      SearchNamesLive
    )
  )
);
