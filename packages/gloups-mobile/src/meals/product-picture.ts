import { EdgeApi } from "@gloups/contracts";
import * as HttpApiClient from "effect/http-api/HttpApiClient";

import { expo } from "../../app.json";

const { catalogue } = HttpApiClient.urlBuilder(EdgeApi, {
  baseUrl: expo.extra.apiUrl,
});

/** Where our copy of a packaging is. It is public: it needs no session. */
export const productPicture = ({
  barcode,
  whole = false,
}: {
  readonly barcode: string;
  /** At its full size, rather than a card's. */
  readonly whole?: boolean;
}): string =>
  catalogue.image({
    params: { code: barcode },
    query: whole ? { size: "full" } : {},
  });
