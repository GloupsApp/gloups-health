import { Pressable } from "@effect/ui-native/kit/Pressable";
import { RefreshControl } from "@effect/ui-native/kit/RefreshControl";
import * as Native from "@effect/ui-native/Native";
import { WeighIn } from "@gloups/domain/rules/body";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Schema from "effect/Schema";
import * as Command from "effect/ui/Command";
import * as Component from "effect/ui/Component";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import { CoachButton } from "#cards/CoachButton";
import { failureOf } from "#days/day";
import { formatKcal } from "#format/format";
import { t } from "#i18n/index";
import { Icon, type IconName } from "#kit/Icon";
import { Scroll } from "#kit/Scroll";
import { Heading, Text } from "#kit/Text";
import { type Look, theme } from "#kit/theme";
import { ToastEffect, Toasts, ToastsMessage } from "#kit/Toasts";
import { SignedIn } from "#session/components/SignedIn";
import { CorrectWeight, RemoveWeight } from "#weights/commands";
import { Broken } from "#weights/components/Broken";
import { hasMacros, Macros } from "#weights/components/Macros";
import { StaleNote } from "#weights/components/StaleNote";
import { Summary } from "#weights/components/Summary";
import { Unread } from "#weights/components/Unread";
import { Week } from "#weights/components/Week";
import { WeighIns } from "#weights/components/WeighIns";
import { hasWhy, Why } from "#weights/components/Why";
import * as Weights from "#weights/layer";
import { ReadProgress, Refresh } from "#weights/queries/ReadProgress";

import { AppRoute } from "../../routes.ts";

const Section = Schema.Literals(["week", "why", "weighIns"]);
type Section = typeof Section.Type;

const Message = UiSchema.TaggedEnum({
  Toggled: { section: Section },
  Pulled: {},
  Refreshed: {},
  PressedProfile: {},
  CorrectedWeighIn: { at: Schema.Int, kg: Schema.Finite },
  RemovedWeighIn: { weight: WeighIn },
  /** It is off, and `undo` puts it back. */
  TookOff: { undo: ToastEffect },
  Failed: { doing: Schema.Literals(["notCorrected", "notRemoved"]) },
  Kept: {},
});
type Message = typeof Message.Type;

/** A row of the group under the summary, which opens what it holds in place. */
const Fold = (
  h: Look<Message>,
  {
    first = false,
    icon,
    label,
    open,
    section,
    value = "",
  }: {
    readonly section: Section;
    readonly icon: IconName;
    readonly label: string;
    readonly value?: string | undefined;
    readonly open: boolean;
    readonly first?: boolean | undefined;
  }
) => {
  const { hairline, scheme } = h.reads.app;
  const { color, space } = theme(scheme);

  return h.view.key(section).children(
    !first &&
      h.view.style({
        backgroundColor: color.line,
        height: hairline,
        marginLeft: 46,
      }),
    Pressable(h, {
      onPress: Message.Toggled({ section }),
      props: { pressedStyle: { backgroundColor: color.surface } },
    })
      .props({
        accessibilityLabel: value === "" ? label : `${label}, ${value}`,
        accessibilityState: { expanded: open },
        accessible: true,
        role: "button",
      })
      .style({
        alignItems: "center",
        flexDirection: "row",
        gap: 10,
        minHeight: 48,
        paddingLeft: space.lg,
        paddingRight: 14,
      })
      .children(
        Icon({ color: color.inkSecondary, name: icon, size: 20 }),
        Text(h, "body").style({ flex: 1 }).children(label),
        // Large text goes to the name first.
        value !== "" &&
          Text(h, "body", "inkSecondary")
            .prop("maxFontSizeMultiplier", 1.4)
            .children(value),
        h.view
          .style({ transform: [{ rotate: open ? "90deg" : "0deg" }] })
          .children(
            Icon({
              color: color.inkTertiary,
              name: "chevron",
              size: 14,
              weight: "bold",
            })
          )
      )
  );
};

/**
 * Whether it works and when the goal is reached, with the weigh-in at hand.
 * The week, the why and the readings wait one press below.
 */
export const ProgressTab = Native.component({
  name: "ProgressTab",
  model: Schema.Struct({
    open: Schema.NullOr(Section),
    /** Only a pull spins: the figures move by themselves. */
    refreshing: Schema.Boolean,
  }),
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
    init: () => ({ open: null, refreshing: false }),
    update: {
      CorrectedWeighIn: ($, { at, kg }) =>
        $.run(
          CorrectWeight.make({ at, kg, person: $.reads.person }).pipe(
            Command.match({
              onFailure: () => Message.Failed({ doing: "notCorrected" }),
              onSuccess: () => Message.Kept(),
            })
          )
        ),
      Failed: ($, { doing }) =>
        $.send(
          Toasts,
          ToastsMessage.Shown({
            toast: {
              message: t(
                $.reads.app.language,
                `home.progress.weighIns.${doing}`
              ),
            },
          })
        ),
      Kept: ($) => $.model,
      PressedProfile: ($) =>
        $.run(AppRoute.Profile.push().pipe(Command.asNoop)),
      Pulled: ($) =>
        $.evolve({ refreshing: true }).run(
          Refresh.make({}).pipe(
            Command.map(() => Message.Refreshed()),
            Command.afterRefetch("10 seconds")
          )
        ),
      Refreshed: ($) => $.evolve({ refreshing: false }),
      RemovedWeighIn: ($, { weight: { at, kg } }) =>
        $.run(
          RemoveWeight.make({
            at,
            kg,
            notRestored: t(
              $.reads.app.language,
              "home.progress.weighIns.notRestored"
            ),
            person: $.reads.person,
          }).pipe(
            Command.match({
              onFailure: () => Message.Failed({ doing: "notRemoved" }),
              onSuccess: ({ undo }) => Message.TookOff({ undo }),
            })
          )
        ),
      Toggled: ($, { section }) =>
        $.evolve({ open: (open) => (open === section ? null : section) }),
      TookOff: ($, { undo }) => {
        const { language } = $.reads.app;

        return $.send(
          Toasts,
          ToastsMessage.Shown({
            toast: {
              action: {
                label: t(language, "home.progress.weighIns.undo"),
                run: undo,
              },
              message: t(language, "home.progress.weighIns.removed"),
            },
          })
        );
      },
    },
    view: (h, { open, refreshing }) => {
      const { language, scheme } = h.reads.app;
      const { color, radius, space } = theme(scheme);
      const progress = h.queries.progress.pipe(
        AsyncResult.value,
        Option.getOrNull
      );
      const told = progress?.told ?? null;
      const trouble = progress?.trouble ?? failureOf(h.queries.progress);

      if (told === null) {
        return Unread(h, {
          onRetry: Message.Pulled(),
          retrying: refreshing,
          trouble,
        });
      }

      const { now, report, targets, weighIns } = told;
      const { week } = report;
      const fallback = () => Broken(h);

      return Scroll(h)
        .key("progress")
        .children(
          RefreshControl(h)
            .refreshing(refreshing)
            .style({ tintColor: color.accent })
            .on("refresh", Message.Pulled()),
          h.view
            .style({
              alignItems: "center",
              flexDirection: "row",
              gap: space.sm,
            })
            .children(
              Heading(h, "title")
                .props({
                  adjustsFontSizeToFit: true,
                  minimumFontScale: 0.6,
                  numberOfLines: 1,
                })
                .style({ flex: 1 })
                .children(t(language, "home.progress.screen.title")),
              CoachButton(h, {})
            ),
          trouble !== null && StaleNote(h, trouble),
          Summary(h, {
            now,
            onProfile: Message.PressedProfile(),
            person: h.reads.person,
            report,
          }),
          h.view
            .style({
              backgroundColor: color.card,
              borderCurve: "continuous",
              borderRadius: radius.card,
              marginTop: 12,
              overflow: "hidden",
            })
            .children(
              Fold(h, {
                first: true,
                icon: "calendar",
                label: t(language, "home.progress.screen.week"),
                open: open === "week",
                section: "week",
                value:
                  week.averageKcal > 0
                    ? t(language, "home.progress.screen.perDay", {
                        kcal: formatKcal(week.averageKcal, language),
                      })
                    : "",
              }),
              open === "week" && [
                Week(h, { fallback, props: { report } }),
                hasMacros(report) &&
                  Macros(h, { fallback, props: { report, targets } }),
              ],
              hasWhy(report) && [
                Fold(h, {
                  icon: "info",
                  label: t(language, "home.progress.screen.why"),
                  open: open === "why",
                  section: "why",
                }),
                open === "why" && Why(h, { fallback, props: { now, report } }),
              ],
              weighIns.length > 0 && [
                Fold(h, {
                  icon: "list",
                  label: t(language, "home.progress.screen.weighIns"),
                  open: open === "weighIns",
                  section: "weighIns",
                  value: String(weighIns.length),
                }),
                open === "weighIns" &&
                  WeighIns(h, {
                    fallback,
                    onEmit: {
                      Corrected: ({ at, kg }) =>
                        Message.CorrectedWeighIn({ at, kg }),
                      Removed: ({ weight }) =>
                        Message.RemovedWeighIn({ weight }),
                    },
                    props: { weighIns },
                  }),
              ]
            )
        );
    },
  })
  .pipe(Component.provide(Weights.layer));
