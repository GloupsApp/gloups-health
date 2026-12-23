import * as Native from "@effect/ui-native/Native";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Command from "effect/ui/Command";
import * as Component from "effect/ui/Component";
import * as Router from "effect/ui/Router";
import * as RouterStack from "effect/ui/RouterStack";
import * as UiSchema from "effect/ui/UiSchema";

import {
  Ambient,
  AmbientMessage,
  initial,
  PaintWindow,
  Surroundings,
} from "./ambient/components/Ambient.ts";
import { ScanSession } from "./ambient/components/ScanSession.ts";
import { Unsaved } from "./ambient/components/Unsaved.ts";
import { theme } from "./kit/theme.ts";
import { ToastHost } from "./kit/ToastHost.ts";
import { Toasts } from "./kit/Toasts.ts";
import * as Insets from "./native/Insets.ts";
import { NativeStack } from "./native/Screens.ts";
import { ActivityPage } from "./pages/activity.ts";
import { BatchPage } from "./pages/batch/index.ts";
import { BatchSessionPage } from "./pages/batch/session.ts";
import { CameraPage } from "./pages/camera.ts";
import { CoachPage } from "./pages/coach.ts";
import { ConsentPage } from "./pages/consent.ts";
import { CoursesPage } from "./pages/courses.ts";
import { DayPage } from "./pages/day.ts";
import { HistoryPage } from "./pages/history.ts";
import { LogPage } from "./pages/log.ts";
import { MacroPage } from "./pages/macro.ts";
import { ManualPage } from "./pages/manual.ts";
import { MealPage } from "./pages/meal.ts";
import { NutrientPage } from "./pages/nutrient.ts";
import { OnboardingPage } from "./pages/onboarding.ts";
import { PaywallPage } from "./pages/paywall.ts";
import { PhotoPage } from "./pages/photo.ts";
import { ProductPage } from "./pages/product.ts";
import { ProductsPage } from "./pages/products.ts";
import { ScannerPage } from "./pages/scanner.ts";
import { SessionPage } from "./pages/session.ts";
import { AgentsPage } from "./pages/settings/agents.ts";
import { FavoritesPage } from "./pages/settings/favorites.ts";
import { HealthPage } from "./pages/settings/health.ts";
import { KitchenPage } from "./pages/settings/kitchen.ts";
import { OfflinePage } from "./pages/settings/offline.ts";
import { ProfilePage } from "./pages/settings/profile.ts";
import { SignInPage } from "./pages/sign-in.ts";
import { TabsPage } from "./pages/Tabs.ts";
import { Unavailable } from "./pages/Unavailable.ts";
import { WeekPage } from "./pages/week.ts";
import { WeightPage } from "./pages/weight.ts";
import { WelcomePage } from "./pages/welcome.ts";
import { AppRoute, presentationOf } from "./routes.ts";

const Message = UiSchema.TaggedEnum({
  Navigated: { navigation: RouterStack.Navigation(AppRoute) },
  /** Native closed screens, or was stopped from it: the Router follows. */
  Dismissed: { count: Schema.Int },
  MeasuredInsets: { insets: Insets.Insets },
});

const AppView = Native.component({
  name: "App",
  props: Schema.Struct({
    /** What the link that started the app opens. */
    link: Schema.NullOr(AppRoute),
    stack: RouterStack.Stack(AppRoute),
    surroundings: Surroundings,
  }),
  model: Schema.Struct({ stack: RouterStack.Stack(AppRoute) }),
  message: Message,
  reads: { app: Ambient, unsaved: Unsaved },
}).make({
  init: ($) => {
    const { link, stack } = $.props;
    const first = $.set({ stack });

    return link === null
      ? first
      : first.run(Router.push(AppRoute, link).pipe(Command.asNoop));
  },
  update: {
    Dismissed: ($, { count }) =>
      $.run(
        ...Arr.makeBy(count, () => Router.Back.make({}).pipe(Command.asNoop))
      ),
    MeasuredInsets: ($, { insets }) =>
      $.send(Ambient, AmbientMessage.ChangedInsets({ insets })),
    Navigated: ($, { navigation }) =>
      $.evolve({
        stack: (stack) => RouterStack.follow(AppRoute, stack, navigation),
      }),
  },
  subscriptions: ({ model }) => [
    RouterStack.subscription(AppRoute, model.stack, (navigation) =>
      Message.Navigated({ navigation })
    ),
  ],
  view: (h, { stack }) => {
    const { app, unsaved } = h.reads;
    const top = Arr.lastNonEmpty(stack);
    const [first] = stack;

    return Insets.SafeAreaProvider(h, (insets) =>
      Message.MeasuredInsets({ insets })
    ).children(
      NativeStack(h, {
        background: theme(app.scheme).color.background,
        entries: stack,
        onDismissCancelled: (count) => Message.Dismissed({ count }),
        onDismissed: (count) => Message.Dismissed({ count }),
        options: (route) => ({
          ...presentationOf(route),
          blocked: unsaved && route === top.route,
        }),
        screen: (_, { id, route }) => {
          const fallback = () =>
            Unavailable(h, {
              onClose:
                id === first.id ? undefined : Message.Dismissed({ count: 1 }),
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
 * What the first screen needs, read before it is drawn. The Router starts at
 * the link that started the app: the tabs take its place and it opens over
 * them, or closing it would leave nothing.
 */
export const props = Effect.gen(function* () {
  const router = yield* Router.Router;
  const start = yield* Router.currentRoute(AppRoute);
  const link = AppRoute.isAnyOf(["Tabs"])(start) ? null : start;

  if (link !== null) {
    yield* router.replace(AppRoute.Tabs());
  }

  const { stack } = yield* RouterStack.props(AppRoute);

  return { link, stack, surroundings: yield* initial };
});

/** The app, with the state every screen shares. */
export const App = Component.provide(AppView, [
  PaintWindow.layer,
  {
    provider: Ambient,
    props: ({ surroundings }) => ({ initial: surroundings }),
  },
  Unsaved,
  ScanSession,
  Toasts,
]);
