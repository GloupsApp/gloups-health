import * as Native from "@effect/ui-native/Native";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Schema from "effect/Schema";
import * as Command from "effect/ui/Command";
import * as Component from "effect/ui/Component";
import * as Router from "effect/ui/Router";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import { SourcesLink } from "#cards/SourcesLink";
import { failureOf } from "#days/day";
import { t } from "#i18n/index";
import { Scroll } from "#kit/Scroll";
import { Sheet } from "#kit/Sheet";
import { Heading } from "#kit/Text";
import { theme } from "#kit/theme";
import { SignedIn } from "#session/components/SignedIn";
import { hasCurve } from "#weights/chart";
import { Broken } from "#weights/components/Broken";
import { Road } from "#weights/components/Road";
import { Trajectory } from "#weights/components/Trajectory";
import { Unread } from "#weights/components/Unread";
import * as Weights from "#weights/layer";
import { ReadProgress, Refresh } from "#weights/queries/ReadProgress";

import { AppRoute } from "../routes.ts";

const Message = UiSchema.TaggedEnum({
  PressedClose: {},
  PressedProfile: {},
  PressedRetry: {},
  Retried: {},
});

/** The weight in full: the periods, every reading, the road and the target. */
export const WeightPage = Native.component({
  name: "WeightPage",
  model: Schema.Struct({ retrying: Schema.Boolean }),
  message: Message,
  reads: { app: Ambient, person: SignedIn },
  queries: {
    progress: {
      query: ReadProgress,
      args: ({ reads }) => ({ person: reads.person }),
    },
  },
})
  .make({
    init: () => ({ retrying: false }),
    update: {
      PressedClose: ($) => $.run(Router.Back.make({}).pipe(Command.asNoop)),
      PressedProfile: ($) =>
        $.run(AppRoute.Profile.push().pipe(Command.asNoop)),
      PressedRetry: ($) =>
        $.evolve({ retrying: true }).run(
          Refresh.make({}).pipe(
            Command.map(() => Message.Retried()),
            Command.afterRefetch("10 seconds")
          )
        ),
      Retried: ($) => $.evolve({ retrying: false }),
    },
    view: (h, { retrying }) => {
      const { language, scheme } = h.reads.app;
      const { space } = theme(scheme);
      const progress = h.queries.progress.pipe(
        AsyncResult.value,
        Option.getOrNull
      );
      const told = progress?.told ?? null;

      return Sheet(h, {
        children:
          told === null
            ? Unread(h, {
                onRetry: Message.PressedRetry(),
                retrying,
                trouble: progress?.trouble ?? failureOf(h.queries.progress),
              })
            : Scroll(h, { sheet: true })
                .contentContainerStyle({ gap: 12 })
                .children(
                  Heading(h, "title")
                    .style({ paddingHorizontal: space.xs })
                    .children(t(language, "details.weight.title")),
                  hasCurve(told.report) &&
                    Trajectory(h, {
                      fallback: () => Broken(h),
                      props: { now: told.now, report: told.report },
                    }),
                  told.report.target !== null &&
                    Road(h, {
                      now: told.now,
                      onProfile: Message.PressedProfile(),
                      report: told.report,
                      target: told.report.target,
                    }),
                  h.view
                    .style({ paddingHorizontal: space.lg })
                    .children(SourcesLink(h, { props: { look: "line" } }))
                ),
        onClose: Message.PressedClose(),
      });
    },
  })
  .pipe(Component.provide(Weights.layer));
