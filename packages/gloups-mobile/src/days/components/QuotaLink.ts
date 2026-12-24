import * as Native from "@effect/ui-native/Native";
import { SavedMe } from "@gloups/client/saved";
import { analysesState } from "@gloups/domain/rules/quota";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Schema from "effect/Schema";
import * as Command from "effect/ui/Command";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import { t } from "#i18n/index";
import { Tap } from "#kit/Tap";
import { Text } from "#kit/Text";
import { theme } from "#kit/theme";
import { SignedIn } from "#session/components/SignedIn";

import { AppRoute } from "../../routes.ts";

const Message = UiSchema.TaggedEnum({ Pressed: {} });

/**
 * What the free plan has left of today, once that is one analysis or none. A
 * counter that talks every day is noise: it matters at the end.
 */
export const QuotaLink = Native.component({
  name: "QuotaLink",
  props: Schema.Struct({ now: Schema.Int }),
  model: Schema.Null,
  message: Message,
  queries: {
    me: { query: SavedMe, args: ({ reads }) => ({ person: reads.person }) },
  },
  reads: { app: Ambient, person: SignedIn },
}).make({
  init: () => null,
  update: {
    Pressed: ($) =>
      $.run(
        AppRoute.Paywall.push({ search: { reason: "low" } }).pipe(
          Command.asNoop
        )
      ),
  },
  view: (h) => {
    const { language, scheme } = h.reads.app;
    const left = h.queries.me.pipe(
      AsyncResult.value,
      Option.flatMap(({ state }) => state),
      Option.map((account) => analysesState(account, h.props.now).remaining),
      Option.getOrNull
    );

    if (left === null || left > 1) {
      return h.view;
    }

    const quota =
      left === 0
        ? t(language, "home.quota.noneLeft")
        : t(language, "home.quota.leftOne", { n: left });

    return Tap(h, { id: "quota", onPress: Message.Pressed() })
      .prop(
        "accessibilityLabel",
        t(language, "home.today.quota.label", { quota })
      )
      .style({
        justifyContent: "center",
        minHeight: 44,
        paddingHorizontal: 2 * theme(scheme).space.screen,
      })
      .children(
        Text(h, "caption", "inkSecondary").children(
          `${quota}. `,
          Text(h, "meta", "accentText").children(
            t(language, "home.today.quota.see")
          )
        )
      );
  },
});
