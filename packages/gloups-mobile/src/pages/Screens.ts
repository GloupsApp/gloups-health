import * as Native from "@effect/ui-native/Native";
import { SavedBody, SavedMe } from "@gloups/client/saved";
import * as Arr from "effect/Array";
import * as Predicate from "effect/Predicate";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Schema from "effect/Schema";
import * as Command from "effect/ui/Command";
import * as Component from "effect/ui/Component";
import * as Router from "effect/ui/Router";
import * as RouterStack from "effect/ui/RouterStack";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import { ScanSession } from "#ambient/components/ScanSession";
import { Unsaved } from "#ambient/components/Unsaved";
import { theme } from "#kit/theme";
import { ToastHost } from "#kit/ToastHost";
import { Toasts } from "#kit/Toasts";
import { NativeStack } from "#native/Screens";
import { StartFrom, TellOfPolicy } from "#session/commands";
import { Session, SessionMessage } from "#session/components/Session";
import { SignedIn } from "#session/components/SignedIn";
import { DropWrites } from "#session/leaving";
import { openJournal } from "#session/open-journal";
import { placeOf } from "#session/place";
import { PhoneSession } from "#session/services/KeptSession";

import { AppRoute, presentationOf } from "../routes.ts";
import { ActivityPage } from "./activity.ts";
import { BatchPage } from "./batch/index.ts";
import { BatchSessionPage } from "./batch/session.ts";
import { CameraPage } from "./camera.ts";
import { CoachPage } from "./coach.ts";
import { ConsentPage } from "./consent.ts";
import { CoursesPage } from "./courses.ts";
import { DayPage } from "./day.ts";
import { HistoryPage } from "./history.ts";
import { LogPage } from "./log.ts";
import { MacroPage } from "./macro.ts";
import { ManualPage } from "./manual.ts";
import { MealPage } from "./meal.ts";
import { NutrientPage } from "./nutrient.ts";
import { OnboardingPage } from "./onboarding.ts";
import { Opening } from "./Opening.ts";
import { PaywallPage } from "./paywall.ts";
import { PhotoPage } from "./photo.ts";
import { ProductPage } from "./product.ts";
import { ProductsPage } from "./products.ts";
import { ScannerPage } from "./scanner.ts";
import { SessionPage } from "./session.ts";
import { AgentsPage } from "./settings/agents.ts";
import { FavoritesPage } from "./settings/favorites.ts";
import { HealthPage } from "./settings/health.ts";
import { KitchenPage } from "./settings/kitchen.ts";
import { OfflinePage } from "./settings/offline.ts";
import { ProfilePage } from "./settings/profile.ts";
import { SignInPage } from "./sign-in.ts";
import { TabsPage } from "./Tabs.ts";
import { Unavailable } from "./Unavailable.ts";
import { WeekPage } from "./week.ts";
import { WeightPage } from "./weight.ts";
import { WelcomePage } from "./welcome.ts";

const Message = UiSchema.TaggedEnum({
  /** Native closed screens, or was stopped from it: the Router follows. */
  Dismissed: { count: Schema.Int },
  /** The phone knows more of the account. */
  Learned: {},
  Placed: {},
  Dropped: {},
});

const dismissed = (count: number) => Message.Dismissed({ count });

const ScreensView = Native.component({
  name: "Screens",
  props: Schema.Struct({
    session: PhoneSession,
    /** They have just signed in: where they go depends on their account. */
    isNew: Schema.Boolean,
    stack: RouterStack.Stack(AppRoute),
  }),
  model: Schema.Struct({
    /** Nothing shows until the phone knows where they belong. */
    hidden: Schema.Boolean,
    /** Whether they were shown to their place, which is done once. */
    placed: Schema.Boolean,
    refused: Schema.Boolean,
  }),
  message: Message,
  queries: {
    body: {
      query: SavedBody,
      args: ({ props }) => ({ person: props.session.person }),
      onChange: () => Message.Learned(),
    },
    me: {
      query: SavedMe,
      args: ({ props }) => ({ person: props.session.person }),
      onChange: () => Message.Learned(),
    },
  },
  reads: { app: Ambient, unsaved: Unsaved },
}).make({
  init: ($) => ({ hidden: $.props.isNew, placed: false, refused: false }),
  update: {
    Dismissed: ($, { count }) =>
      $.run(
        ...Arr.makeBy(count, () => Router.Back.make({}).pipe(Command.asNoop))
      ),
    Dropped: ($) => $.send(Session, SessionMessage.Left({ why: "refused" })),
    Learned: ($) => {
      const { body, me } = $.queries;
      const place = placeOf({ body, me });

      if (place === "refused") {
        return $.model.refused
          ? $.model
          : $.evolve({ refused: true }).run(
              DropWrites.make().pipe(Command.as(Message.Dropped()))
            );
      }

      if ($.model.placed) {
        return $.model;
      }

      if (place === "home") {
        return $.set({ hidden: false, placed: true, refused: false }).run(
          TellOfPolicy.make().pipe(Command.asNoop)
        );
      }

      if (place === "consent") {
        return $.evolve({ placed: true }).run(
          StartFrom.make({ route: AppRoute.Consent() }).pipe(
            Command.as(Message.Placed())
          )
        );
      }

      // With no network and nothing saved, the tabs say so themselves.
      return Predicate.or(AsyncResult.isInitial, AsyncResult.isWaiting)(me)
        ? $.model
        : $.evolve({ hidden: false });
    },
    Placed: ($) => $.evolve({ hidden: false }),
  },
  view: (h, { hidden }) => {
    const { app, unsaved } = h.reads;
    const { stack } = h.props;
    const top = Arr.lastNonEmpty(stack);
    const [first] = stack;

    if (hidden) {
      return Opening(h);
    }

    return h.view.style({ flex: 1 }).children(
      NativeStack(h, {
        background: theme(app.scheme).color.background,
        entries: stack,
        onDismissCancelled: dismissed,
        onDismissed: dismissed,
        options: (route) => ({
          ...presentationOf(route),
          blocked: unsaved && route === top.route,
        }),
        screen: (_, { id, route }) => {
          const fallback = () =>
            Unavailable(h, {
              onClose: id === first.id ? undefined : dismissed(1),
            });

          // The view gathers what each page requires.
          return h.view.style({ flex: 1 }).children(
            AppRoute.match(route, {
              Activity: () => ActivityPage(h, { fallback }),
              Agents: () => AgentsPage(h, { fallback }),
              Batch: () => BatchPage(h, { fallback }),
              BatchSession: () => BatchSessionPage(h, { fallback }),
              Camera: ({ search }) =>
                CameraPage(h, { fallback, props: search }),
              Coach: ({ search }) => CoachPage(h, { fallback, props: search }),
              Consent: () => ConsentPage(h, { fallback }),
              Courses: () => CoursesPage(h, { fallback }),
              Day: ({ params }) => DayPage(h, { fallback, props: params }),
              Favorites: () => FavoritesPage(h, { fallback }),
              Health: () => HealthPage(h, { fallback }),
              History: () => HistoryPage(h, { fallback }),
              Kitchen: () => KitchenPage(h, { fallback }),
              Log: ({ search }) => LogPage(h, { fallback, props: search }),
              Macro: ({ params }) => MacroPage(h, { fallback, props: params }),
              Manual: ({ search }) =>
                ManualPage(h, { fallback, props: search }),
              Meal: ({ params, search }) =>
                MealPage(h, { fallback, props: { ...params, ...search } }),
              Nutrient: ({ params }) =>
                NutrientPage(h, { fallback, props: params }),
              Offline: () => OfflinePage(h, { fallback }),
              Onboarding: () => OnboardingPage(h, { fallback }),
              Paywall: ({ search }) =>
                PaywallPage(h, { fallback, props: search }),
              Photo: ({ params, search }) =>
                PhotoPage(h, { fallback, props: { ...params, ...search } }),
              Product: ({ search }) =>
                ProductPage(h, { fallback, props: search }),
              Products: () => ProductsPage(h, { fallback }),
              Profile: () => ProfilePage(h, { fallback }),
              Scanner: ({ search }) =>
                ScannerPage(h, { fallback, props: search }),
              Session: () => SessionPage(h, { fallback }),
              SignIn: ({ search }) =>
                SignInPage(h, { fallback, props: search }),
              Tabs: () =>
                TabsPage(h, { fallback, props: { covered: id !== top.id } }),
              Week: () => WeekPage(h, { fallback }),
              Weight: () => WeightPage(h, { fallback }),
              Welcome: () => WelcomePage(h, { fallback }),
            })
          );
        },
      }),
      ToastHost(h, {})
    );
  },
});

/**
 * The app of whoever is signed in. Another session, even of the same person,
 * builds all of it again, and nothing of the one before is left in memory.
 */
export const Screens = Component.provide(
  Component.provide(ScreensView, [
    Unsaved,
    ScanSession,
    Toasts,
    { provider: SignedIn, props: ({ session: { person } }) => ({ person }) },
  ]),
  { key: ({ session }) => session, layer: openJournal }
);
