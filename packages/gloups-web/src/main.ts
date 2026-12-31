import { Effect, Layer } from "effect";
import { FetchHttpClient } from "effect/http";
import { Router } from "effect/ui";
import { BrowserHost, BrowserRouter } from "effect/ui/html";

import { App } from "./app.ts";
import { AppRoute } from "./routes.ts";

const container = document.querySelector("#app");

if (container !== null) {
  BrowserHost.mount(App, Router.props(AppRoute), container).pipe(
    Layer.provide([
      BrowserRouter.layer({ routes: AppRoute }),
      FetchHttpClient.layer,
    ]),
    Layer.launch,
    Effect.runFork
  );
}
