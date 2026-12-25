import * as NativeRouter from "@effect/ui-native/NativeRouter";
import { IsoDate } from "@gloups/domain/rules/calendar";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Route from "effect/ui/Route";
import * as Router from "effect/ui/Router";

import type { ScreenOptions } from "./native/Screens.ts";

const text = Schema.optional(Schema.String);
/** The day to write to. Without it, today. */
const date = Schema.optional(IsoDate);

/**
 * Every place in the app, at the paths reminders and `gloups://` links have
 * always used: `AppRoute.Day.push({ params: { date } })` goes there.
 */
export const AppRoute = Router.navigable(
  Route.union({
    Tabs: Route.make("/"),

    Activity: Route.make("/activity"),
    Agents: Route.make("/settings/agents"),
    Batch: Route.make("/batch"),
    BatchSession: Route.make("/batch/session"),
    Camera: Route.make("/camera", { search: { date } }),
    /** `ask` is written in the field, for the person to send. */
    Coach: Route.make("/coach", { search: { ask: text } }),
    Consent: Route.make("/consent"),
    Courses: Route.make("/courses"),
    Day: Route.make("/day/:date", { params: { date: IsoDate } }),
    Favorites: Route.make("/settings/favorites"),
    Health: Route.make("/settings/health"),
    History: Route.make("/history"),
    Kitchen: Route.make("/settings/kitchen"),
    /**
     * `q` is written in the field, for the person to send: a link can say
     * anything. `meal` is a reading already under way.
     */
    Log: Route.make("/log", { search: { date, meal: text, q: text } }),
    Macro: Route.make("/macro/:key", { params: { key: Schema.String } }),
    /** `meal` is one that could not be read, which this one takes the place of. */
    Manual: Route.make("/manual", { search: { date, meal: text, q: text } }),
    /** `date` is the day that holds the meal. */
    Meal: Route.make("/meal/:id", {
      params: { id: Schema.String },
      search: { date },
    }),
    Nutrient: Route.make("/nutrient/:key", { params: { key: Schema.String } }),
    Offline: Route.make("/settings/offline"),
    Onboarding: Route.make("/onboarding"),
    Paywall: Route.make("/paywall", {
      search: {
        reason: Schema.optional(
          Schema.Literals(["quota", "low", "settings", "coach"])
        ),
      },
    }),
    /** The photos of a meal, or the packaging of the product `id`. */
    Photo: Route.make("/photo/:id", {
      params: { id: Schema.String },
      search: {
        kind: Schema.optional(Schema.Literal("product")),
        photos: Schema.String.pipe(Schema.Array, Schema.optional),
      },
    }),
    Product: Route.make("/product", { search: { barcode: Schema.String } }),
    Products: Route.make("/products"),
    Profile: Route.make("/settings/profile"),
    /** `shop` ticks what it scans off the shopping list. */
    Scanner: Route.make("/scanner", {
      search: { mode: Schema.optional(Schema.Literal("shop")) },
    }),
    Session: Route.make("/session"),
    SignIn: Route.make("/sign-in", {
      search: {
        mode: Schema.optional(Schema.Literals(["sign-up", "sign-in"])),
      },
    }),
    /** What each figure stands on. */
    Sources: Route.make("/sources"),
    Week: Route.make("/week"),
    Weight: Route.make("/weight"),
    Welcome: Route.make("/welcome"),
  })
);
export type AppRoute = typeof AppRoute.Type;

const isTabs = AppRoute.isAnyOf(["Tabs"]);

/**
 * The path a link opens. One to the tabs only brings the app forward: pushed,
 * the tabs would open a second time, over whatever page is open.
 */
export const linkedPath = (url: string): string | undefined =>
  NativeRouter.pathOf(["gloups://"], url).pipe(
    Option.filter((path) => !Option.exists(AppRoute.parse(path), isTabs)),
    Option.getOrUndefined
  );

const pushed: ScreenOptions = { presentation: "push" };
/** Between the screens of an account, which are steps and not places. */
const step: ScreenOptions = { animation: "fade", presentation: "push" };
const sheet: ScreenOptions = { presentation: "modal" };
const fullScreen: ScreenOptions = {
  animation: "fade",
  presentation: "fullScreenModal",
};

const isFullScreen = AppRoute.isAnyOf(["Camera", "Photo", "Scanner"]);
const isStep = AppRoute.isAnyOf(["Consent", "Onboarding", "SignIn", "Welcome"]);
const isPushed = AppRoute.isAnyOf(["BatchSession", "History", "Tabs"]);

const isSources = AppRoute.isAnyOf(["Sources"]);

/**
 * Whether `route` may open over the screens that start with `first`. Only the
 * sources do over a step of the set-up, whoever is signed in: no link does.
 */
export const opensOver = ({
  first,
  route,
}: {
  readonly first: AppRoute;
  readonly route: AppRoute;
}): boolean => !isStep(first) || isSources(route);

/** How the screen of `route` arrives: as a sheet, unless said otherwise. */
export const presentationOf = (route: AppRoute): ScreenOptions => {
  if (isFullScreen(route)) {
    return fullScreen;
  }

  if (isStep(route)) {
    return step;
  }

  return isPushed(route) ? pushed : sheet;
};
