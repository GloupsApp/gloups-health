import type { Html } from "effect/ui/html";

import {
  buttonClass,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Wordmark,
} from "#components/ui";

import { AppRoute } from "../routes.ts";

export const HomePage = <M>(h: Html.H<M>) =>
  h.div(
    Wordmark(h),
    Card(h).children(
      CardHeader(h).children(
        CardTitle(h).children("Your Gloups, anywhere"),
        CardDescription(h).children(
          "Connect Gloups to the assistant you already use. Add it as a connector, and it will send you here to sign in and choose what it may do."
        )
      ),
      CardContent(h).children(
        h.a
          .class(buttonClass("outline", "default", "w-full"))
          .attr("href", AppRoute.Agents.href())
          .children("See your connected assistants")
      )
    )
  );
