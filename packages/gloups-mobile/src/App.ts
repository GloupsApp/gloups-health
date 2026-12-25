import * as Native from "@effect/ui-native/Native";
import * as Effect from "effect/Effect";
import * as Num from "effect/Number";
import * as Predicate from "effect/Predicate";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import * as Schema from "effect/Schema";
import * as Command from "effect/ui/Command";
import * as Component from "effect/ui/Component";
import * as Router from "effect/ui/Router";
import * as RouterStack from "effect/ui/RouterStack";
import * as UiSchema from "effect/ui/UiSchema";

import {
  Ambient,
  AmbientLive,
  AmbientMessage,
  initial,
  Surroundings,
} from "./ambient/components/Ambient.ts";
import * as Insets from "./native/Insets.ts";
import { Entrance, isEntrance } from "./pages/Entrance.ts";
import { Opening } from "./pages/Opening.ts";
import { Screens } from "./pages/Screens.ts";
import { Unavailable } from "./pages/Unavailable.ts";
import { AppRoute, opensOver } from "./routes.ts";
import { readSession, SessionRead } from "./session/commands.ts";
import {
  Session,
  SessionMessage,
  SessionState,
} from "./session/components/Session.ts";

const Message = UiSchema.TaggedEnum({
  Navigated: { navigation: RouterStack.Navigation(AppRoute) },
  MeasuredInsets: { insets: Insets.Insets },
  /** The keychain was closed, and the person asks to look again. */
  Retried: {},
  /** What a session keeps open could not be opened. */
  Reopened: {},
});

const AppView = Native.component({
  name: "App",
  props: Schema.Struct({
    /** What the link that started the app opens. */
    link: Schema.NullOr(AppRoute),
    session: SessionRead,
    stack: RouterStack.Stack(AppRoute),
    surroundings: Surroundings,
  }),
  model: Schema.Struct({
    stack: RouterStack.Stack(AppRoute),
    /** How often the screens were built again after they failed. */
    attempt: Schema.Int,
  }),
  message: Message,
  reads: { app: Ambient, session: Session },
}).make({
  init: ($) => {
    const { link, session, stack } = $.props;
    const first = $.set({ attempt: 0, stack });

    return link === null || session.session === null
      ? first
      : first.run(Router.push(AppRoute, link).pipe(Command.asNoop));
  },
  update: {
    MeasuredInsets: ($, { insets }) =>
      $.send(Ambient, AmbientMessage.ChangedInsets({ insets })),
    Navigated: ($, { navigation }) => {
      const next = $.evolve({
        stack: (stack) => RouterStack.follow(AppRoute, stack, navigation),
      });

      const { index, route } = navigation;
      const [{ route: first }] = $.model.stack;

      // A link opens nothing until someone is signed in, and set up.
      return index > 0 &&
        ((Predicate.isTagged($.reads.session, "SignedOut") &&
          !isEntrance(route)) ||
          !opensOver({ first, route }))
        ? next.run(Router.Back.make({}).pipe(Command.asNoop))
        : next;
    },
    Reopened: ($) => $.evolve({ attempt: Num.increment }),
    Retried: ($) => $.send(Session, SessionMessage.Retried()),
  },
  subscriptions: ({ model }) => [
    RouterStack.subscription(AppRoute, model.stack, (navigation) =>
      Message.Navigated({ navigation })
    ),
  ],
  view: (h, { attempt, stack }) =>
    Insets.SafeAreaProvider(h, (insets) =>
      Message.MeasuredInsets({ insets })
    ).children(
      SessionState.match(h.reads.session, {
        Changing: () => Opening(h),
        Locked: () => Unavailable(h, { onRetry: Message.Retried() }),
        SignedIn: ({ isNew, session }) =>
          Screens(h, {
            fallback: () => Unavailable(h, { onRetry: Message.Reopened() }),
            key: String(attempt),
            props: { isNew, session, stack },
          }),
        SignedOut: () => Entrance(h, { props: { stack } }),
      })
    ),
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

  return {
    link,
    session: yield* readSession,
    stack,
    surroundings: yield* initial,
  };
});

/** The app, with the state every screen shares. */
export const App = Component.provide(AppView, [
  AmbientLive,
  // A session has its own, which a page drawn as the app starts cannot wait for.
  AtomRegistry.layer,
  {
    provider: Ambient,
    props: ({ surroundings }) => ({ initial: surroundings }),
  },
  {
    provider: Session,
    props: ({ session }) => ({ initial: session }),
  },
]);
