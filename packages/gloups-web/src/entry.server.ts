/// <reference types="effect/ui/html/HtmlServerViteDocument" />

import { Effect, Layer } from "effect";
import { HttpRouter, HttpServerResponse } from "effect/http";
import { layerHttp } from "effect/ui/html/HtmlServerHttp";
import { document } from "virtual:effect/ui/document";

import { App } from "./app";
import { AppRoute } from "./routes";

/** Every response forbids framing so no other site can embed sign-in or consent. */
const SecurityHeaders = HttpRouter.middleware(
  (handle) =>
    handle.pipe(
      Effect.map((response) =>
        HttpServerResponse.setHeaders(response, {
          "Content-Security-Policy": "frame-ancestors 'none'",
          "Referrer-Policy": "no-referrer",
          "X-Content-Type-Options": "nosniff",
          "X-Frame-Options": "DENY",
        })
      )
    ),
  { global: true }
);

export const prerender: readonly string[] = ["/"];

export default Layer.mergeAll(
  SecurityHeaders,
  layerHttp(App, {
    base: import.meta.env.BASE_URL,
    document,
    routes: AppRoute,
  })
);
