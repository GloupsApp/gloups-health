import * as Native from "@effect/ui-native/Native";
import * as Arr from "effect/Array";
import * as Schema from "effect/Schema";
import * as Command from "effect/ui/Command";
import * as Router from "effect/ui/Router";
import * as RouterStack from "effect/ui/RouterStack";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import { theme } from "#kit/theme";
import { NativeStack } from "#native/Screens";

import { AppRoute, presentationOf } from "../routes.ts";
import { SignInPage } from "./sign-in.ts";
import { Unavailable } from "./Unavailable.ts";
import { WelcomePage } from "./welcome.ts";

const Message = UiSchema.TaggedEnum({ Dismissed: { count: Schema.Int } });

const dismissed = (count: number) => Message.Dismissed({ count });

/** The two screens of a phone nobody is signed in on. */
export const isEntrance = AppRoute.isAnyOf(["SignIn", "Welcome"]);

/** The app of a phone nobody is signed in on. */
export const Entrance = Native.component({
  name: "Entrance",
  props: Schema.Struct({ stack: RouterStack.Stack(AppRoute) }),
  model: Schema.Null,
  message: Message,
  reads: { app: Ambient },
}).make({
  init: () => null,
  update: {
    Dismissed: ($, { count }) =>
      $.run(
        ...Arr.makeBy(count, () => Router.Back.make({}).pipe(Command.asNoop))
      ),
  },
  view: (h) =>
    NativeStack(h, {
      background: theme(h.reads.app.scheme).color.background,
      // A link opens nothing here: the app takes it off the stack.
      entries: Arr.filter(h.props.stack, ({ route }) => isEntrance(route)),
      onDismissCancelled: dismissed,
      onDismissed: dismissed,
      options: presentationOf,
      screen: (_, { route }) => {
        const fallback = () => Unavailable(h);

        return h.view
          .style({ flex: 1 })
          .children(
            AppRoute.isAnyOf(["SignIn"])(route)
              ? SignInPage(h, { fallback, props: route.search })
              : WelcomePage(h, { fallback })
          );
      },
    }),
});
