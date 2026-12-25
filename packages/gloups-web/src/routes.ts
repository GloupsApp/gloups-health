import { Schema } from "effect";
import { Route } from "effect/ui";

export const AppRoute = Route.union({
  Agents: Route.make("/agents"),
  Consent: Route.make("/consent", {
    search: {
      client_id: Schema.optional(Schema.String),
      redirect_uri: Schema.optional(Schema.String),
      scope: Schema.optional(Schema.String),
    },
  }),
  Home: Route.make("/"),
  NotFound: Route.make("/*"),
  SignIn: Route.make("/sign-in", {
    search: {
      client_id: Schema.optional(Schema.String),
    },
  }),
});
