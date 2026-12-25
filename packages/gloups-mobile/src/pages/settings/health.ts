import { ActivityIndicator } from "@effect/ui-native/kit/ActivityIndicator";
import * as Linking from "@effect/ui-native/kit/Linking";
import { Switch } from "@effect/ui-native/kit/Switch";
import * as Native from "@effect/ui-native/Native";
import type { Language } from "@gloups/domain/rules/language";
import * as Arr from "effect/Array";
import * as Schema from "effect/Schema";
import * as Command from "effect/ui/Command";
import * as Router from "effect/ui/Router";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import { t } from "#i18n/index";
import { Button } from "#kit/Button";
import { Group } from "#kit/Group";
import { Icon } from "#kit/Icon";
import { Intro } from "#kit/Intro";
import { Scroll } from "#kit/Scroll";
import { Sheet } from "#kit/Sheet";
import { Tap } from "#kit/Tap";
import { Eyebrow, Text } from "#kit/Text";
import { type Look, theme } from "#kit/theme";
import * as Svg from "#native/Svg";
import {
  ConnectHealth,
  KeepHealthChoices,
  ReadHealthLink,
} from "#profile/health";
import { HealthPreferences } from "#sync/health-settings";
import { ReadHealth } from "#sync/HealthSync";

/** What goes from Health to Gloups, one switch each. */
const Choice = Schema.Literals(["activity", "weight", "steps"]);
type Choice = typeof Choice.Type;

const PATHS: Readonly<Record<Choice, string>> = {
  activity: "M13 3 5 14h6l-1 7 8-11h-6z",
  steps:
    "M7.5 3.5c2 0 3 2 2.7 4.5L9.6 12H6L5 8.5c-.5-3 .5-5 2.5-5zM6.2 15h3.2v.8a1.6 1.6 0 0 1-3.2 0zM16.5 7c2 0 3 2 2.5 5l-1 3.5h-3.6L13.8 11.5c-.3-2.5.7-4.5 2.7-4.5z",
  weight:
    "M7 4h10a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3zM8.3 10.5a5 5 0 0 1 7.4 0M12 11l1.3-2",
};

/** How the last read went. */
const Outcome = Schema.Struct({
  status: Schema.Literals(["synced", "unavailable", "denied", "failed"]),
  days: Schema.Int,
});
type Outcome = typeof Outcome.Type;

const Message = UiSchema.TaggedEnum({
  PressedClose: {},
  ReadLink: {
    available: Schema.Boolean,
    connected: Schema.Boolean,
    preferences: HealthPreferences,
  },
  PressedSettings: {},
  PressedSync: {},
  Connected: { granted: Schema.Boolean },
  Synced: { outcome: Outcome },
  Toggled: { choice: Choice },
});
type Message = typeof Message.Type;

const sync = ReadHealth.make().pipe(
  Command.map((read) =>
    Message.Synced({
      outcome: { days: read?.days ?? 0, status: read?.status ?? "failed" },
    })
  )
);

const saidOf = (outcome: Outcome | null, language: Language): string => {
  const store = t(language, "account.healthStore.iosFull");

  if (outcome === null) {
    return t(language, "account.health.status.notConnected");
  }

  const { days, status } = outcome;

  switch (status) {
    case "synced": {
      if (days === 0) {
        return t(language, "account.health.status.upToDate");
      }

      return days === 1
        ? t(language, "account.health.status.daysOne", { count: days })
        : t(language, "account.health.status.daysOther", { count: days });
    }

    case "failed": {
      return t(language, "account.health.status.failed");
    }

    default: {
      return t(language, `account.health.status.${status}`, { store });
    }
  }
};

const Store = (
  h: Look<Message>,
  {
    available,
    busy,
    outcome,
  }: {
    readonly available: boolean;
    readonly busy: boolean;
    readonly outcome: Outcome | null;
  }
) => {
  const { hairline, language, scheme } = h.reads.app;
  const { color, space } = theme(scheme);
  const isSynced = outcome?.status === "synced";
  // Connected once, a read that failed is tried again without Health's sheet.
  const action = t(
    language,
    isSynced || outcome?.status === "failed"
      ? "account.health.syncNow"
      : "account.health.connect"
  );

  return Group(h).children(
    h.view
      .style({
        alignItems: "center",
        flexDirection: "row",
        gap: space.md,
        minHeight: 60,
        paddingHorizontal: space.lg,
        paddingVertical: 10,
      })
      .children(
        h.view
          .style({
            alignItems: "center",
            backgroundColor: color.surface,
            borderRadius: 8,
            height: 30,
            justifyContent: "center",
            width: 30,
          })
          .children(
            Icon({ color: color.danger, name: "heart", size: 18, solid: true })
          ),
        h.view.style({ flex: 1 }).children(
          Text(h, "bodyStrong").children(
            t(language, "account.healthStore.iosFull")
          ),
          Text(h, "caption", "inkSecondary")
            .prop("accessibilityLiveRegion", "polite")
            .children(
              busy
                ? t(language, "account.health.reading")
                : saidOf(outcome, language)
            )
        ),
        isSynced &&
          Icon({
            color: color.positiveText,
            name: "check",
            size: 18,
            weight: "bold",
          })
      ),
    Tap(h, {
      dim: !busy,
      disabled: busy || !available,
      id: "sync",
      onPress: Message.PressedSync(),
      state: { busy },
    })
      .prop("accessibilityLabel", action)
      .style({
        alignItems: "center",
        borderTopColor: color.line,
        borderTopWidth: hairline,
        flexDirection: "row",
        gap: space.sm,
        marginLeft: space.lg,
        minHeight: 48,
        paddingRight: space.lg,
      })
      .children(
        Text(h, "body", "accentText").style({ flex: 1 }).children(action),
        busy && ActivityIndicator(h, { props: { color: color.accent } })
      )
  );
};

const Choices = (
  h: Look<Message>,
  {
    available,
    preferences,
  }: {
    readonly available: boolean;
    readonly preferences: HealthPreferences;
  }
) => {
  const { hairline, language, scheme } = h.reads.app;
  const { color, space } = theme(scheme);

  return Group(h).children(
    Arr.map(Choice.literals, (choice, index) => {
      const label = t(language, `account.health.rows.${choice}`);

      return h.view
        .key(choice)
        .style({
          alignItems: "center",
          flexDirection: "row",
          paddingLeft: space.lg,
        })
        .children(
          h.view
            .style({
              alignItems: "center",
              backgroundColor: color.accent,
              borderRadius: 8,
              height: 30,
              justifyContent: "center",
              width: 30,
            })
            .children(
              Svg.Svg({ height: 18, viewBox: [0, 0, 24, 24], width: 18 })
                .props({
                  accessibilityElementsHidden: true,
                  importantForAccessibility: "no-hide-descendants",
                })
                .children(
                  Svg.Path.props({
                    d: PATHS[choice],
                    fill: "none",
                    stroke: color.onPrimary,
                    strokeLinecap: "round",
                    strokeLinejoin: "round",
                    strokeWidth: 2,
                  })
                )
            ),
          h.view
            .style({
              alignItems: "center",
              borderTopColor: color.line,
              borderTopWidth: index === 0 ? 0 : hairline,
              flex: 1,
              flexDirection: "row",
              gap: space.md,
              marginLeft: space.md,
              minHeight: 52,
              paddingRight: space.lg,
            })
            .children(
              Text(h, "body", available ? "ink" : "inkTertiary")
                .style({ flex: 1 })
                .children(label),
              Switch(h, {
                onToggle: () => Message.Toggled({ choice }),
                props: {
                  checked: available && preferences[choice],
                  disabled: !available,
                  trackColor: { false: color.line, true: color.primaryFill },
                },
              })
                .prop("accessibilityLabel", label)
                // The kit puts it at the top of its row.
                .style({ alignSelf: "center" })
            )
        );
    })
  );
};

/** Health never says what it was refused, only that there is nothing. */
const Nothing = (h: Look<Message>) => {
  const { language, scheme } = h.reads.app;
  const { space } = theme(scheme);

  return h.view
    .style({ alignItems: "flex-start", gap: space.sm, paddingLeft: space.lg })
    .children(
      Text(h, "caption", "inkSecondary").children(
        t(language, "account.health.nothing")
      ),
      Button(h, {
        id: "settings",
        label: t(language, "common.openSettings"),
        onPress: Message.PressedSettings(),
        size: "compact",
        variant: "secondary",
      })
    );
};

/** Health, and what goes from it to Gloups. Only iOS has one to connect. */
export const HealthPage = Native.component({
  name: "HealthPage",
  model: Schema.Struct({
    available: Schema.Boolean,
    busy: Schema.Boolean,
    outcome: Schema.NullOr(Outcome),
    preferences: HealthPreferences,
  }),
  message: Message,
  reads: { app: Ambient },
}).make({
  // It reads Health as soon as it opens.
  init: ($) =>
    $.set({
      available: false,
      busy: true,
      outcome: null,
      preferences: {
        activity: true,
        steps: true,
        weight: true,
        writeMeals: true,
        writeWeights: true,
      },
    }).run(ReadHealthLink.make().pipe(Command.map(Message.ReadLink))),
  update: {
    Connected: ($, { granted }) =>
      granted
        ? $.run(sync)
        : $.evolve({
            busy: false,
            outcome: () => ({ days: 0, status: "denied" as const }),
          }),
    PressedClose: ($) => $.run(Router.Back.make({}).pipe(Command.asNoop)),
    PressedSettings: ($) =>
      $.run(Linking.OpenSettings.make({}).pipe(Command.asNoop)),
    PressedSync: ($) => {
      const { outcome } = $.model;
      const isLinked =
        outcome?.status === "synced" || outcome?.status === "failed";

      return $.evolve({ busy: true }).run(
        isLinked
          ? sync
          : ConnectHealth.make().pipe(
              Command.map((granted) => Message.Connected({ granted }))
            )
      );
    },
    ReadLink: ($, { available, connected, preferences }) => {
      // A link that lands here on Android has nothing to show.
      if ($.reads.app.os !== "ios") {
        return $.run(Router.Back.make({}).pipe(Command.asNoop));
      }

      const known = $.evolve({ available, preferences: () => preferences });

      if (!available) {
        return known.evolve({
          busy: false,
          outcome: () => ({ days: 0, status: "unavailable" as const }),
        });
      }

      return connected ? known.run(sync) : known.evolve({ busy: false });
    },
    Synced: ($, { outcome }) =>
      $.evolve({ busy: false, outcome: () => outcome }),
    Toggled: ($, { choice }) => {
      const preferences = {
        ...$.model.preferences,
        [choice]: !$.model.preferences[choice],
      };

      return $.evolve({ preferences: () => preferences }).run(
        KeepHealthChoices.make({ preferences }).pipe(Command.asNoop)
      );
    },
  },
  view: (h, { available, busy, outcome, preferences }) => {
    const { language, os, scheme } = h.reads.app;
    const { space } = theme(scheme);

    return os === "ios"
      ? Sheet(h, {
          children: Scroll(h, { sheet: true }).children(
            h.view.style({ gap: space.xl, paddingTop: space.xs }).children(
              Intro(h, {
                title: t(language, "account.health.title"),
                words: t(language, "account.health.intro"),
              }),
              Store(h, { available, busy, outcome }),
              (outcome?.status === "denied" ||
                (outcome?.status === "synced" && outcome.days === 0)) &&
                Nothing(h),
              h.view.style({ gap: 6 }).children(
                Eyebrow(h)
                  .style({ paddingHorizontal: space.lg })
                  .children(t(language, "account.health.reads")),
                Choices(h, { available, preferences }),
                Text(h, "caption", "inkSecondary")
                  .style({ paddingHorizontal: space.lg })
                  .children(
                    t(language, "account.health.sources", {
                      store: t(language, "account.healthStore.iosFull"),
                    })
                  )
              )
            )
          ),
          done: true,
          onClose: Message.PressedClose(),
        })
      : h.view;
  },
});
