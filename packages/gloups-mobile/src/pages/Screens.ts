import * as Native from "@effect/ui-native/Native";
import { SavedBody, SavedMe } from "@gloups/client/saved";
import * as Arr from "effect/Array";
import * as Num from "effect/Number";
import * as Option from "effect/Option";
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
import { openJournal } from "#session/open-journal";
import { consentOf, placeOf } from "#session/place";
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
import { SourcesPage } from "./sources.ts";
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
  /** From a past day, whatever screens led there. */
  LeftForToday: {},
});

const goBack = (times: number) =>
  Arr.makeBy(times, () => Router.Back.make({}).pipe(Command.asNoop));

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
    /** How often a day sent them back to today, for the tabs to follow. */
    todays: Schema.Int,
    /** Whether they were shown to their place, which is done once. */
    placed: Schema.Boolean,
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
  init: ($) => ({ hidden: $.props.isNew, placed: false, todays: 0 }),
  update: {
    Dismissed: ($, { count }) => $.run(...goBack(count)),
    LeftForToday: ($) =>
      $.evolve({ todays: Num.increment }).run(
        ...goBack($.props.stack.length - 1)
      ),
    Learned: ($) => {
      const { body, me } = $.queries;
      const place = placeOf({ body, me });

      if (place === "refused") {
        return $.send(Session, SessionMessage.Left({ why: "refused" }));
      }

      if ($.model.placed) {
        return $.model;
      }

      if (place === "home") {
        return $.evolve({ hidden: false, placed: true }).run(
          ...Arr.map(me.pipe(consentOf, Option.toArray), ({ givenAt }) =>
            TellOfPolicy.make({ agreedAt: givenAt }).pipe(Command.asNoop)
          )
        );
      }

      if (place === "consent" || place === "onboarding") {
        return $.evolve({ placed: true }).run(
          StartFrom.make({
            route:
              place === "consent" ? AppRoute.Consent() : AppRoute.Onboarding(),
          }).pipe(Command.as(Message.Placed()))
        );
      }

      // With no network and nothing saved, the tabs say so themselves.
      return Predicate.or(AsyncResult.isInitial, AsyncResult.isWaiting)(me)
        ? $.model
        : $.evolve({ hidden: false });
    },
    Placed: ($) => $.evolve({ hidden: false }),
  },
  view: (h, { hidden, todays }) => {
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
          const page = {
            fallback: () =>
              Unavailable(h, {
                onClose: id === first.id ? undefined : dismissed(1),
              }),
            // Two days can be open, one over the other.
            key: String(id),
          };

          // The view gathers what each page requires.
          return h.view.style({ flex: 1 }).children(
            AppRoute.match(route, {
              Activity: () => ActivityPage(h, { ...page }),
              Agents: () => AgentsPage(h, { ...page }),
              Batch: () => BatchPage(h, { ...page }),
              BatchSession: () => BatchSessionPage(h, { ...page }),
              Camera: ({ search }) => CameraPage(h, { ...page, props: search }),
              Coach: ({ search }) => CoachPage(h, { ...page, props: search }),
              Consent: () => ConsentPage(h, { ...page }),
              Courses: () => CoursesPage(h, { ...page }),
              Day: ({ params }) =>
                DayPage(h, {
                  ...page,
                  onEmit: { LeftForToday: () => Message.LeftForToday() },
                  props: params,
                }),
              Favorites: () => FavoritesPage(h, { ...page }),
              Health: () => HealthPage(h, { ...page }),
              History: () => HistoryPage(h, { ...page }),
              Kitchen: () => KitchenPage(h, { ...page }),
              Log: ({ search }) => LogPage(h, { ...page, props: search }),
              Macro: ({ params }) => MacroPage(h, { ...page, props: params }),
              Manual: ({ search }) => ManualPage(h, { ...page, props: search }),
              Meal: ({ params, search }) =>
                MealPage(h, { ...page, props: { ...params, ...search } }),
              Nutrient: ({ params }) =>
                NutrientPage(h, { ...page, props: params }),
              Offline: () => OfflinePage(h, { ...page }),
              Onboarding: () =>
                OnboardingPage(h, {
                  ...page,
                  props: { covered: id !== top.id },
                }),
              Paywall: ({ search }) =>
                PaywallPage(h, { ...page, props: search }),
              Photo: ({ params, search }) =>
                PhotoPage(h, { ...page, props: { ...params, ...search } }),
              Product: ({ search }) =>
                ProductPage(h, { ...page, props: search }),
              Products: () => ProductsPage(h, { ...page }),
              Profile: () =>
                ProfilePage(h, { ...page, props: { covered: id !== top.id } }),
              Scanner: ({ search }) =>
                ScannerPage(h, {
                  ...page,
                  props: { ...search, covered: id !== top.id },
                }),
              Session: () => SessionPage(h, { ...page }),
              SignIn: ({ search }) => SignInPage(h, { ...page, props: search }),
              Sources: () => SourcesPage(h, { ...page }),
              Tabs: () =>
                TabsPage(h, {
                  ...page,
                  props: { covered: id !== top.id, todays },
                }),
              Week: () => WeekPage(h, { ...page }),
              Weight: () => WeightPage(h, { ...page }),
              Welcome: () => WelcomePage(h, { ...page }),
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
