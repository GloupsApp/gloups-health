import * as Layer from "effect/Layer";

import { scrubHint, writes } from "./commands.ts";
import { ReadProgress, Refresh } from "./queries/ReadProgress.ts";
import { SavedMonth } from "./queries/SavedMonth.ts";

/** All that a page on the weight asks for, over what the session holds. */
export const layer = Layer.mergeAll(
  ReadProgress.layer,
  Refresh.layer,
  writes,
  scrubHint
).pipe(Layer.provide(SavedMonth.layer));
