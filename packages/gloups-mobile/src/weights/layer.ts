import * as Layer from "effect/Layer";

import { scrubHint, writes } from "./commands.ts";
import { ReadProgressLive, RefreshLive } from "./queries/ReadProgress.ts";

/** All that a page on the weight asks for, over what the session holds. */
export const layer = Layer.mergeAll(
  ReadProgressLive,
  RefreshLive,
  writes,
  scrubHint
);
