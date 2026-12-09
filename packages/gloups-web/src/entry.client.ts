import { Effect, Layer } from "effect";
import { Router } from "effect/ui";
import { BrowserHost, BrowserRouter, HtmlHydrate } from "effect/ui/html";

import { App } from "./app";
import { AppRoute } from "./routes";

const container = document.querySelector("#app");

if (container !== null) {
  const stateElement = document.querySelector("#state");

  const Main = (
    stateElement === null
      ? BrowserHost.mount(App, Router.props(AppRoute), container)
      : HtmlHydrate.hydrate(
          App,
          Router.props(AppRoute),
          container,
          JSON.parse(stateElement.textContent ?? "null")
        )
  ).pipe(
    Layer.provide(
      BrowserRouter.layer({
        base: import.meta.env.BASE_URL,
        routes: AppRoute,
      })
    )
  );

  Layer.launch(Main).pipe(Effect.runFork);
}
