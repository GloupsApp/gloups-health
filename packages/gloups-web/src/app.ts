import { Layer, Schema } from "effect";
import { Component, Head, Router, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { AccountClientLive } from "#agents/services/account-client";
import {
  buttonClass,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Wordmark,
} from "#components/ui";
import { WebAuthLive } from "#session/services/web-auth";

import { SOCIAL_PROVIDERS } from "./config.ts";
import { AgentsPage } from "./pages/agents-page.ts";
import { ConsentPage } from "./pages/consent-page.ts";
import { HomePage } from "./pages/home-page.ts";
import { SignInPage } from "./pages/sign-in-page.ts";
import { AppRoute } from "./routes.ts";

const AppMessage = UiSchema.TaggedEnum({ ChangedRoute: { route: AppRoute } });

/** The site, over whichever sign-in and API client it is given. */
export const AppNoDeps = Html.component({
  message: AppMessage,
  model: Schema.Struct({ route: AppRoute }),
  name: "GloupsWeb",
  props: Schema.Struct({ route: AppRoute }),
}).make({
  head: () => [
    Head.title("Gloups"),
    Head.titleTemplate((title) =>
      title === "Gloups" ? title : `${title} · Gloups`
    ),
  ],
  init: ($) => ({ route: $.props.route }),
  subscriptions: ({ model }) => [
    Router.subscription(AppRoute, model.route, (route) =>
      AppMessage.ChangedRoute({ route })
    ),
  ],
  update: { ChangedRoute: (_, { route }) => ({ route }) },
  view: (h, { route }) =>
    h.main
      .class(
        "mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center px-4 py-10"
      )
      .children(
        AppRoute.match(route, {
          Agents: (matched) =>
            AgentsPage(h, { key: AppRoute.printPath(matched) }),
          Consent: (matched) =>
            ConsentPage(h, {
              key: AppRoute.print(matched),
              props: {
                clientId: matched.search.client_id ?? "",
                redirectUri: matched.search.redirect_uri ?? null,
                scope: matched.search.scope ?? null,
              },
            }),
          Home: () => HomePage(h),
          NotFound: () =>
            h.div(
              Wordmark(h),
              Card(h).children(
                CardHeader(h).children(
                  CardTitle(h).children("Page not found"),
                  CardDescription(h).children(
                    "The page you asked for is not here."
                  )
                ),
                CardContent(h).children(
                  h.a
                    .class(buttonClass("outline", "default", "w-full"))
                    .attr("href", AppRoute.Home.href())
                    .children("Back to Gloups")
                )
              )
            ),
          SignIn: (matched) =>
            SignInPage(h, {
              key: AppRoute.printPath(matched),
              props: {
                fromAgent: matched.search.client_id !== undefined,
                providers: SOCIAL_PROVIDERS,
              },
            }),
        })
      ),
});

export const App = AppNoDeps.pipe(
  Component.provide(Layer.merge(WebAuthLive, AccountClientLive))
);
