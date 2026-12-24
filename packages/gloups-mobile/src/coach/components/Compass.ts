import * as Native from "@effect/ui-native/Native";
import { GloupsUI } from "@gloups/client/GloupsUI";
import { PersonId } from "@gloups/domain/Person.id";
import {
  daysBetween,
  Instant,
  IsoDate,
  mondayOf,
} from "@gloups/domain/rules/calendar";
import { Lever, type LeverDay } from "@gloups/domain/rules/lever";
import * as Arr from "effect/Array";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import { t } from "#i18n/index";
import { BottomSheet } from "#kit/BottomSheet";
import { Group } from "#kit/Group";
import { Icon } from "#kit/Icon";
import { Tap } from "#kit/Tap";
import { Eyebrow, Text } from "#kit/Text";
import { type Look, theme } from "#kit/theme";

import {
  askAbout,
  factsOf,
  monthsUntil,
  progressOn,
  tally,
  weekOf,
} from "../compass.ts";
import { booksOf, daysOf, present, presentOf } from "../queries.ts";

/** Monday first, as the week of the challenge runs. */
const WEEK = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
] as const;

const Message = UiSchema.TaggedEnum({
  PressedAsk: { text: Schema.String },
  PressedCard: {},
  PressedClose: {},
});
type Message = typeof Message.Type;

const CompassEvents = UiSchema.TaggedEnum({
  Asked: { text: Schema.String },
});

/** Kept is filled with the tint, missed filled grey, a day still to come only outlined. */
const Dot = <Msg>(
  h: Look<Msg>,
  {
    day,
    size,
    today = false,
  }: {
    readonly day: LeverDay;
    readonly size: number;
    readonly today?: boolean;
  }
) => {
  const { color } = theme(h.reads.app.scheme);
  const fill = { ahead: "transparent", kept: color.accent, missed: color.line };

  return h.view.style({
    backgroundColor: fill[day],
    borderColor: color.line,
    borderRadius: size / 2,
    borderWidth: day === "ahead" ? 1.5 : 0,
    height: size,
    outlineColor: color.accent,
    outlineOffset: 2,
    outlineWidth: today ? 1.5 : 0,
    width: size,
  });
};

const Days = <Msg>(
  h: Look<Msg>,
  {
    today,
    week,
  }: { readonly week: readonly LeverDay[]; readonly today: string }
) => {
  const { language, scheme } = h.reads.app;
  const { color, font, radius } = theme(scheme);
  const current = daysBetween(mondayOf(today), today);

  return h.view
    .style({
      backgroundColor: color.card,
      borderRadius: radius.card,
      flexDirection: "row",
      paddingHorizontal: 6,
      paddingVertical: 12,
    })
    .children(
      Arr.map(Arr.zip(WEEK, week), ([name, day], index) =>
        h.view
          .key(name)
          .props({
            accessibilityLabel: t(
              language,
              index === current
                ? "home.compass.dayLabelToday"
                : "home.compass.dayLabel",
              {
                day: t(language, `home.dates.weekdays.${name}`),
                state: t(language, `home.compass.state.${day}`),
              }
            ),
            accessible: true,
          })
          .style({ alignItems: "center", flex: 1, gap: 4 })
          .children(
            Dot(h, { day, size: 22, today: index === current }),
            Text(h, "caption", "inkSecondary")
              .style({ ...font.bodyHeavy, fontSize: 11 })
              .children(t(language, `home.progress.week.letters.${name}`))
          )
      )
    );
};

const Facts = <Msg>(
  h: Look<Msg>,
  { tiles, weekendGap }: ReturnType<typeof factsOf>
) => {
  const { language, scheme } = h.reads.app;
  const { color, font, radius, space } = theme(scheme);
  const card = {
    backgroundColor: color.card,
    borderRadius: radius.tile,
    paddingHorizontal: 12,
    paddingVertical: 9,
  };

  return h.view.style({ gap: 6 }).children(
    Eyebrow(h)
      .style({ marginHorizontal: space.lg })
      .children(t(language, "home.compass.recent")),
    h.view.style({ flexDirection: "row", gap: 6 }).children(
      Arr.map(tiles, ({ label, value }) =>
        h.view
          .key(label)
          .props({ accessibilityLabel: `${value} ${label}`, accessible: true })
          .style({ ...card, flex: 1 })
          .children(
            Text(h, "label").style(font.bodyHeavy).children(value),
            Text(h, "caption", "inkSecondary")
              .style({ fontSize: 12 })
              .children(label)
          )
      )
    ),
    weekendGap !== null &&
      h.view
        .props({
          accessibilityLabel: t(language, "home.compass.weekendLabel", {
            gap: weekendGap,
          }),
          accessible: true,
        })
        .style({
          ...card,
          alignItems: "baseline",
          flexDirection: "row",
          justifyContent: "space-between",
        })
        .children(
          Text(h, "caption", "inkSecondary").children(
            t(language, "home.compass.weekend")
          ),
          Text(h, "label").style(font.bodyHeavy).children(weekendGap)
        )
  );
};

const Questions = (
  h: Look<Message>,
  {
    blocked,
    questions,
  }: {
    readonly blocked: boolean;
    readonly questions: readonly {
      readonly label: string;
      readonly text: string;
    }[];
  }
) => {
  const { hairline, scheme } = h.reads.app;
  const { color, space } = theme(scheme);

  return Group(h).children(
    Arr.map(questions, ({ label, text }, index) =>
      Tap(h, {
        disabled: blocked,
        id: `ask-${index}`,
        onPress: Message.PressedAsk({ text }),
      })
        .key(label)
        .prop("accessibilityLabel", label)
        .style({
          borderTopColor: color.line,
          borderTopWidth: index === 0 ? 0 : hairline,
          justifyContent: "center",
          marginLeft: space.lg,
          minHeight: 46,
          paddingRight: space.lg,
        })
        .children(Text(h, "body", "accentText").children(label))
    )
  );
};

/**
 * The one thing pinned above the conversation: the challenge of the week and
 * the days it was kept. A press opens the week day by day, the figures behind
 * it, and two questions ready to ask.
 */
export const Compass = Native.component({
  name: "Compass",
  props: Schema.Struct({
    person: PersonId,
    today: IsoDate,
    now: Instant,
    /** The coach is at another question, and takes none. */
    blocked: Schema.Boolean,
    /** The latest, this week's or an older one. */
    lever: Schema.NullOr(Lever),
  }),
  model: Schema.Struct({ open: Schema.Boolean }),
  message: Message,
  events: CompassEvents,
  reads: { app: Ambient },
  queries: {
    ...present,
    books: {
      queryMany: GloupsUI.MonthBook,
      args: ({ props }) =>
        booksOf({ months: monthsUntil(props.today), person: props.person }),
    },
  },
}).make({
  init: () => ({ open: false }),
  update: {
    PressedAsk: ($, { text }) =>
      $.set({ open: false }).emit(CompassEvents.Asked({ text })),
    PressedCard: () => ({ open: true }),
    PressedClose: () => ({ open: false }),
  },
  view: (h, { open }) => {
    const { language, scheme } = h.reads.app;
    const { color, font, radius, space } = theme(scheme);
    const { blocked, lever, now, today } = h.props;

    const progress = Option.all({
      books: Option.all(daysOf(h.queries.books)),
      present: presentOf({ ...h.props, queries: h.queries }),
    }).pipe(
      Option.map(({ books, present: { body, day } }) =>
        progressOn({ body, books: Arr.flatten(books), day, now, today })
      ),
      Option.getOrNull
    );

    if (progress === null && lever === null) {
      return h.view;
    }

    const facts =
      progress === null ? null : factsOf({ language, progress, today });
    const week = weekOf({ lever, month: progress?.month ?? [], today });
    const { kept, passed } = tally(week ?? []);
    const title =
      week === null || lever === null
        ? t(language, "home.compass.none")
        : lever.title;

    const card = Tap(h, { id: "compass", onPress: Message.PressedCard() })
      .props({
        accessibilityHint: t(language, "home.compass.hint"),
        accessibilityLabel: `${t(language, "home.compass.label", { title })}${
          week === null
            ? ""
            : t(language, "home.compass.keptLabel", { count: kept })
        }`,
      })
      .style({
        alignItems: "center",
        backgroundColor: color.card,
        borderRadius: radius.card,
        flexDirection: "row",
        gap: 10,
        minHeight: 44,
        paddingLeft: space.lg,
        paddingRight: 12,
        paddingVertical: 10,
      })
      .children(
        h.view
          .style({ flex: 1, gap: 2, minWidth: 0 })
          .children(
            Text(h, "caption", "inkSecondary")
              .style({ fontSize: 12, textTransform: "uppercase" })
              .children(t(language, "home.compass.title")),
            Text(h, "label")
              .prop("numberOfLines", 1)
              .style(font.bodyHeavy)
              .children(title),
            week !== null &&
              h.view
                .style({ flexDirection: "row", gap: 4, marginTop: 4 })
                .children(Arr.map(week, (day) => Dot(h, { day, size: 9 })))
          ),
        Icon({
          color: color.inkTertiary,
          name: "chevron",
          size: 13,
          weight: "bold",
        })
      );

    return h.view.children(
      card,
      open &&
        BottomSheet(h, {
          background: color.background,
          children: [
            h.view.style({ gap: 2 }).children(
              Text(h, "bodyStrong").style({ fontSize: 20 }).children(title),
              passed > 0 &&
                Text(h, "caption", "inkSecondary").children(
                  t(language, "home.compass.keptSoFar", {
                    count: kept,
                    passed,
                  })
                )
            ),
            week !== null && Days(h, { today, week }),
            facts !== null &&
              (facts.tiles.length > 0 || facts.weekendGap !== null) &&
              Facts(h, facts),
            Questions(h, {
              blocked,
              questions: [
                askAbout({ language, lever, week }),
                {
                  label: t(language, "home.compass.ask.onTrack.label"),
                  text: t(language, "home.compass.ask.onTrack.text"),
                },
              ],
            }),
          ],
          onClose: Message.PressedClose(),
          title: t(language, "home.compass.title"),
        })
    );
  },
});
