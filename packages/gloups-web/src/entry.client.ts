import { Effect, Layer, Schema } from "effect";
import { type Renderer, Router } from "effect/ui";
import { BrowserHost, BrowserRouter, HtmlHydrate } from "effect/ui/html";

import { App } from "./app";
import { AppRoute } from "./routes";

/** The state the server embedded, read as JSON whatever its shape. */
const StateJson = Schema.fromJsonString(Schema.Unknown);

const container = document.querySelector("#app");

if (container !== null) {
  const stateElement = document.querySelector("#state");

  const Main = (
    stateElement === null
      ? BrowserHost.mount(App, Router.props(AppRoute), container)
      : Layer.unwrap(
          Schema.decodeEffect(StateJson)(
            stateElement.textContent ?? "null"
          ).pipe(
            Effect.map((state) =>
              HtmlHydrate.hydrate(
                App,
                Router.props(AppRoute),
                container,
                // The server wrote it with `HtmlServer.serializeState`.
                state as Renderer.State
              )
            )
          )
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
