import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";
import * as Router from "effect/ui/Router";

import { Notifications } from "#native/services/Notifications";

import { AppRoute } from "../routes.ts";

/** The only places a reminder may open, by the `href` it carries. */
const PLACES = new Map<string, AppRoute>([
  ["/batch/session", AppRoute.BatchSession()],
  ["/camera", AppRoute.Camera({ search: {} })],
  ["/courses", AppRoute.Courses()],
]);

/**
 * Opens what a tapped reminder points to, over the screen there is. Provide the
 * mounted app to it: a tap that starts the app has to find the tabs drawn.
 */
export const layer = Layer.effectDiscard(
  Effect.gen(function* () {
    const { opened } = yield* Notifications;
    const router = yield* Router.Router;

    yield* Stream.runForEach(opened, (href) => {
      const place = PLACES.get(href);

      return place === undefined ? Effect.void : router.push(place);
    }).pipe(Effect.forkScoped);
  })
);
