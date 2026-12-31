import * as Native from "@effect/ui-native/Native";
import {
  addDays,
  atWallClock,
  dayKey,
  Instant,
  localMinuteOfDay,
} from "@gloups/domain/rules/calendar";
import { MealType } from "@gloups/domain/rules/meal";
import * as Arr from "effect/Array";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import { formatMealType, formatTime } from "#format/format";
import { t } from "#i18n/index";
import { BottomSheet } from "#kit/BottomSheet";
import { Icon } from "#kit/Icon";
import { Tap } from "#kit/Tap";
import { Eyebrow, Text } from "#kit/Text";
import { type Look, theme } from "#kit/theme";
import { DateTimeWheel } from "#native/DateTimeWheel";
import { PhoneTime } from "#sync/clock";

import { rule } from "./look.ts";

const Message = UiSchema.TaggedEnum({
  PressedMoment: {},
  PressedClose: {},
  PressedHour: {},
  PickedType: { mealType: MealType },
  PickedDay: { ago: Schema.Int },
  /** Said as minutes before now. */
  PickedShortcut: { ago: Schema.Int },
  PickedHour: { at: Instant },
});
type Message = typeof Message.Type;

const MealMomentEvents = UiSchema.TaggedEnum({
  Filed: { mealType: MealType },
  Eaten: { at: Instant },
});

/** A meal forgotten is noted the next day, rarely later. */
const DAYS = [
  { ago: 0, id: "today" },
  { ago: 1, id: "yesterday" },
  { ago: 2, id: "dayBefore" },
] as const;

/** The hours a meal is usually noted at: now, and the two it takes to get to a phone. */
const SHORTCUTS = [
  { ago: 0, id: "now" },
  { ago: 60, id: "oneHour" },
  { ago: 120, id: "twoHours" },
] as const;

const MINUTE = 60_000;

/** How many days ago it was, null for a day this sheet does not name. */
const daysAgo = (eatenAt: number, { now, zone }: PhoneTime) =>
  Option.getOrNull(
    Arr.findFirst(
      DAYS,
      ({ ago }) => addDays(dayKey(now, zone), -ago) === dayKey(eatenAt, zone)
    )
  );

/** The segments of the sheet. With no `chosen`, each is something to do. */
const Segments = (
  h: Look<Message>,
  items: readonly {
    readonly id: string;
    readonly label: string;
    readonly says: string;
    readonly chosen?: boolean;
    readonly onPress: Message;
  }[]
) => {
  const { color, font } = theme(h.reads.app.scheme);

  return h.view
    .style({
      backgroundColor: color.track,
      borderRadius: 12,
      flexDirection: "row",
      padding: 2,
    })
    .children(
      Arr.map(items, ({ chosen, id, label, onPress, says }) => {
        const active = chosen === true;

        return Tap(h, {
          dim: false,
          disabled: active,
          id,
          onPress,
          ...(chosen !== undefined && { state: { selected: active } }),
        })
          .key(id)
          .prop("accessibilityLabel", label)
          .style({
            alignItems: "center",
            borderRadius: 10,
            flex: 1,
            justifyContent: "center",
            minHeight: 40,
            ...(active && {
              backgroundColor: color.card,
              shadowColor: "#000000",
              shadowOffset: { height: 1, width: 0 },
              shadowOpacity: 0.12,
              shadowRadius: 3,
            }),
          })
          .children(
            Text(h, "meta")
              .style(active ? font.bodyHeavy : font.bodyBold)
              .children(says)
          );
      })
    );
};

/** The four moments, two to a row. */
const Moments = (h: Look<Message>, mealType: MealType) => {
  const { language, scheme } = h.reads.app;
  const { color, font } = theme(scheme);

  return h.view
    .style({ flexDirection: "row", flexWrap: "wrap", gap: 8 })
    .children(
      Arr.map(MealType.literals, (type) => {
        const active = type === mealType;
        const spoken = t(language, `logging.mealMoment.spoken.${type}`);

        return Tap(h, {
          dim: !active,
          disabled: active,
          id: type,
          onPress: Message.PickedType({ mealType: type }),
          state: { selected: active },
        })
          .key(type)
          .prop(
            "accessibilityLabel",
            t(
              language,
              active
                ? "logging.mealMoment.chosenMoment"
                : "logging.mealMoment.fileUnder",
              { spoken }
            )
          )
          .style({
            alignItems: "center",
            backgroundColor: color.card,
            borderColor: active ? color.accent : color.card,
            borderRadius: 16,
            borderWidth: 2,
            flexDirection: "row",
            flexGrow: 1,
            justifyContent: "space-between",
            minHeight: 48,
            paddingHorizontal: 14,
            width: "48%",
          })
          .children(
            Text(h, "label")
              .style(active ? font.bodyHeavy : font.bodyBold)
              .children(formatMealType(type, language)),
            active &&
              Icon({
                color: color.accentText,
                name: "check",
                size: 15,
                weight: "bold",
              })
          );
      })
    );
};

/**
 * Where the meal sits in the day: which moment, and at what hour. A link under
 * the title, since the moment is read from the food and is usually right;
 * everything that changes it lives in the sheet behind it.
 */
export const MealMoment = Native.component({
  name: "MealMoment",
  props: Schema.Struct({
    at: PhoneTime,
    eatenAt: Instant,
    mealType: MealType,
  }),
  model: Schema.Struct({
    open: Schema.Boolean,
    /** How often Android's clock was asked for: each time opens another. */
    clocks: Schema.Int,
  }),
  message: Message,
  events: MealMomentEvents,
  reads: { app: Ambient },
}).make({
  init: () => ({ clocks: 0, open: false }),
  update: {
    // The hour is kept: a lunch forgotten yesterday was eaten at lunchtime.
    PickedDay: ($, { ago }) => {
      const {
        at: { now, zone },
        eatenAt,
      } = $.props;

      return $.emit(
        MealMomentEvents.Eaten({
          at: atWallClock(
            addDays(dayKey(now, zone), -ago),
            localMinuteOfDay(eatenAt, zone),
            zone
          ),
        })
      );
    },
    PickedHour: ($, { at }) => {
      const { zone } = $.props.at;

      return $.emit(
        MealMomentEvents.Eaten({
          at: atWallClock(
            dayKey($.props.eatenAt, zone),
            localMinuteOfDay(at, zone),
            zone
          ),
        })
      );
    },
    PickedShortcut: ($, { ago }) =>
      $.emit(MealMomentEvents.Eaten({ at: $.props.at.now - ago * MINUTE })),
    PickedType: ($, { mealType }) =>
      $.evolve({ open: false }).emit(MealMomentEvents.Filed({ mealType })),
    PressedClose: ($) => $.evolve({ open: false }),
    PressedHour: ($) => $.evolve({ clocks: (clocks) => clocks + 1 }),
    PressedMoment: ($) => $.set({ clocks: 0, open: true }),
  },
  view: (h, { clocks, open }) => {
    const { app } = h.reads;
    const { language, locale, os, scheme } = app;
    const { color, space } = theme(scheme);
    const { at, eatenAt, mealType } = h.props;
    const day = daysAgo(eatenAt, at);
    const time = formatTime(eatenAt, app);
    const past =
      day === null || day.ago === 0
        ? ""
        : `${Str.toLowerCase(t(language, `logging.mealMoment.days.${day.id}`))} `;
    const label = `${formatMealType(mealType, language)} · ${past}${time}`;

    const title = (words: string) =>
      Eyebrow(h)
        .style({ marginHorizontal: space.lg, marginTop: space.md })
        .children(words);

    const wheel = DateTimeWheel(h, {
      at: eatenAt,
      locale,
      onPick: (picked) => Message.PickedHour({ at: picked }),
      scheme,
    });

    // Android has a clock of its own, over the page, and nothing to show in it.
    const hour =
      os === "ios"
        ? wheel
        : h.view.children(
            Tap(h, { id: "hour", onPress: Message.PressedHour() })
              .prop(
                "accessibilityLabel",
                `${t(language, "logging.mealMoment.whatTime")}, ${time}`
              )
              .style({
                alignItems: "center",
                justifyContent: "center",
                minHeight: 56,
              })
              .children(Text(h, "figure", "accentText").children(time)),
            clocks > 0 && wheel.key(String(clocks))
          );

    const sheet = BottomSheet(h, {
      background: color.background,
      children: [
        title(t(language, "logging.mealMoment.whichMoment")).style({
          marginTop: 0,
        }),
        Moments(h, mealType),
        title(t(language, "logging.mealMoment.whichDay")),
        Segments(
          h,
          Arr.map(DAYS, ({ ago, id }) => {
            const says = t(language, `logging.mealMoment.days.${id}`);
            const chosen = ago === day?.ago;

            return {
              chosen,
              id,
              label: chosen
                ? t(language, "logging.mealMoment.chosenDay", { day: says })
                : t(language, "logging.mealMoment.logAt", {
                    when: Str.toLowerCase(says),
                  }),
              onPress: Message.PickedDay({ ago }),
              says,
            };
          })
        ),
        title(t(language, "logging.mealMoment.whatTime")),
        h.view
          .style({
            backgroundColor: color.card,
            borderRadius: 20,
            gap: 4,
            padding: 8,
          })
          .children(
            Segments(
              h,
              Arr.map(SHORTCUTS, ({ ago, id }) => {
                const says = t(language, `logging.mealMoment.shortcuts.${id}`);

                return {
                  id,
                  label: t(language, "logging.mealMoment.logAt", {
                    when: Str.toLowerCase(says),
                  }),
                  onPress: Message.PickedShortcut({ ago }),
                  says,
                };
              })
            ),
            h.view
              .style({ ...rule(h, true), alignItems: "center", marginTop: 4 })
              .children(hour)
          ),
      ],
      gap: 8,
      onClose: Message.PressedClose(),
      title: t(language, "logging.mealMoment.title"),
    });

    return h.view.children(
      Tap(h, {
        dim: false,
        hitSlop: 12,
        id: "moment",
        onPress: Message.PressedMoment(),
      })
        .prop(
          "accessibilityLabel",
          t(language, "logging.mealMoment.changeLabel", { label })
        )
        .style({
          alignItems: "center",
          alignSelf: "flex-start",
          flexDirection: "row",
          gap: 4,
        })
        .children(
          Text(h, "meta", "accentText").children(label),
          Icon({
            color: color.accentText,
            name: "chevronDown",
            size: 10,
            weight: "bold",
          })
        ),
      open && sheet
    );
  },
});
