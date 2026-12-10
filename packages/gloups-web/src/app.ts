import { Schema } from "effect";
import { Head, Router, UiSchema } from "effect/ui";
import { Html, HtmlHead } from "effect/ui/html";

import {
  buttonClass,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Wordmark,
} from "./components/ui";
import { AgentsPage } from "./pages/agents-page";
import { ConsentPage } from "./pages/consent-page";
import { HomePage } from "./pages/home-page";
import { SignInPage } from "./pages/sign-in-page";
import { AppRoute } from "./routes";

const AppMessage = UiSchema.TaggedEnum({
  ChangedRoute: { route: AppRoute },
});

export const App = Html.component({
  message: AppMessage,
  model: Schema.Struct({ route: AppRoute }),
  name: "GloupsWeb",
  props: Schema.Struct({ route: AppRoute }),
}).make({
  head: () => [
    Head.title("Gloups"),
    Head.titleTemplate((title) =>
      title === "Gloups" ? "Gloups" : `${title} · Gloups`
    ),
    HtmlHead.lang("en"),
  ],
  init: ($) => ({ route: $.props.route }),
  subscriptions: ({ model }) => [
    Router.subscription(AppRoute, model.route, (route) =>
      AppMessage.ChangedRoute({ route })
    ),
  ],
  update: {
    ChangedRoute: (_, { route }) => ({ route }),
  },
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
              props: { fromAgent: matched.search.client_id !== undefined },
            }),
        })
      ),
});
