import { Router } from "effect/ui";

import { AppRoute } from "./routes.ts";

/** The routes with the Commands that go to them. */
export const AppNavigation = Router.navigable(AppRoute);
