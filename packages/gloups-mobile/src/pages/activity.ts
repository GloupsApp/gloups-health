import { ActivityIndicator } from "@effect/ui-native/kit/ActivityIndicator";
import * as Native from "@effect/ui-native/Native";
import { GloupsUI } from "@gloups/client/GloupsUI";
import { SavedDay } from "@gloups/client/saved";
import type { BodyState } from "@gloups/domain/Body/Body.state";
import type { DaySummary } from "@gloups/domain/rules/day";
import { MIN_BUDGET_KCAL, WATCH_CREDIT } from "@gloups/domain/rules/nutrition";
import * as Arr from "effect/Array";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Schema from "effect/Schema";
import * as Command from "effect/ui/Command";
import * as Router from "effect/ui/Router";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import { ExpectingNote } from "#cards/ExpectingNote";
import { SourcesLink } from "#cards/SourcesLink";
import { type Parts, partsOf, readText, walkText } from "#days/activity";
import { ArrowRow, lineStyle } from "#days/components/Disclosure";
import { Fortnight } from "#days/components/Fortnight";
import { personal, readDay, sheetOf } from "#days/day";
import { formatKcal, MINUS_SIGN } from "#format/format";
import { formatDecimal } from "#i18n/format";
import { t } from "#i18n/index";
import { beside } from "#kit/beside";
import { Scroll } from "#kit/Scroll";
import { Sheet } from "#kit/Sheet";
import { Tap } from "#kit/Tap";
import { Heading, Text } from "#kit/Text";
import { type Look, theme } from "#kit/theme";
import { SignedIn } from "#session/components/SignedIn";
import { PhoneTime, ticking } from "#sync/clock";
import { HealthReadAt, ReadHealth } from "#sync/HealthSync";

import { AppRoute } from "../routes.ts";
import { Unavailable } from "./Unavailable.ts";

const Message = UiSchema.TaggedEnum({
  Ticked: { time: PhoneTime },
  PressedClose: {},
  PressedHow: {},
  PressedGoal: {},
  PressedRead: {},
  ReadIt: {},
  PressedUndo: {},
  Undone: {},
  NotUndone: {},
});
type Message = typeof Message.Type;

/** A white group with round corners. */
const Card = (h: Look<Message>) => {
  const { color, radius, space } = theme(h.reads.app.scheme);

  return h.view.style({
    backgroundColor: color.card,
    borderRadius: radius.card,
    marginTop: space.md,
    overflow: "hidden",
  });
};

/** One line of the addition. */
const Term = (
  h: Look<Message>,
  {
    detail,
    isFirst = false,
    kcal,
    label,
    sign,
  }: {
    readonly label: string;
    readonly kcal: number;
    /** How it counts. The first line only starts the sum. */
    readonly sign?: "+" | typeof MINUS_SIGN;
    readonly detail?: string;
    readonly isFirst?: boolean;
  }
) => {
  const { fill, row } = beside(h);

  return h.view
    .key(label)
    .style({ ...lineStyle(h, { isFirst }), paddingVertical: 12 })
    .children(
      h.view
        .style({ alignItems: "baseline", gap: 12, ...row })
        .children(
          Text(h, "body").style(fill).children(label),
          Text(h, "body", sign === undefined ? "ink" : "inkSecondary").children(
            `${sign === undefined ? "" : `${sign} `}${formatKcal(kcal, h.reads.app.language)}\u00A0cal`
          )
        ),
      detail !== undefined &&
        Text(h, "caption", "inkSecondary")
          .style({ marginTop: 2 })
          .children(detail)
    );
};

const signOf = (kcal: number) => (kcal < 0 ? MINUS_SIGN : "+");

/** What the pace asked for adds or takes, by its name. */
const paceLabel = (
  h: Look<Message>,
  { parts: { delta }, profile }: Known
): string => {
  const { language } = h.reads.app;

  if (profile === null) {
    return t(
      language,
      delta < 0 ? "details.activity.lose" : "details.activity.gain"
    );
  }

  return t(
    language,
    delta < 0 ? "details.activity.loseRate" : "details.activity.gainRate",
    { rate: formatDecimal(profile.rateKgPerWeek, language) }
  );
};

interface Known {
  readonly parts: Parts;
  readonly profile: BodyState["profile"];
}

/** The goal as the addition it is, down to its total. */
const Addition = (
  h: Look<Message>,
  {
    known,
    undoFailed,
    undoing,
  }: {
    readonly known: Known;
    readonly undoing: boolean;
    readonly undoFailed: boolean;
  }
) => {
  const { language, scheme } = h.reads.app;
  const { text } = theme(scheme);
  const { fill, row } = beside(h);
  const { adjust, bonus, delta, goal, lifted, resting, usual } = known.parts;
  const kcal = formatKcal(goal, language);

  return Card(h).children(
    Term(h, {
      isFirst: true,
      kcal: resting + usual,
      label: t(language, "details.activity.bodyBurns"),
    }),
    delta !== 0 &&
      Term(h, {
        kcal: Math.abs(delta),
        label: paceLabel(h, known),
        sign: signOf(delta),
      }),
    adjust !== 0 && [
      Term(h, {
        detail: t(language, "details.activity.adjustmentDetail"),
        kcal: Math.abs(adjust),
        label: t(language, "details.activity.adjustment"),
        sign: signOf(adjust),
      }).style({ paddingBottom: 0 }),
      h.view
        .key("undo")
        .style({ ...lineStyle(h, { isFirst: true }), paddingBottom: 12 })
        .children(
          Tap(h, {
            disabled: undoing,
            id: "undo",
            onPress: Message.PressedUndo(),
            state: { busy: undoing },
          })
            .prop(
              "accessibilityLabel",
              t(language, "details.activity.undoAdjustment")
            )
            .style({
              alignSelf: "flex-start",
              justifyContent: "center",
              minHeight: 44,
            })
            .children(
              Text(h, "label", "accentText").children(
                t(language, "details.activity.undoAdjustment")
              )
            ),
          // Said here: a toast would be under this sheet.
          undoFailed &&
            Text(h, "caption", "danger")
              .prop("role", "alert")
              .children(t(language, "home.today.trouble.server"))
        ),
    ],
    lifted > 0 &&
      Term(h, {
        kcal: lifted,
        label: t(language, "details.activity.floor"),
        sign: "+",
      }),
    bonus > 0 &&
      Term(h, {
        kcal: bonus,
        label: t(language, "details.activity.movedMore"),
        sign: "+",
      }),
    h.view
      .key("total")
      .props({
        accessibilityLabel: t(language, "details.activity.totalLabel", {
          kcal,
        }),
        accessible: true,
      })
      .style({
        ...lineStyle(h, { isFirst: false }),
        alignItems: "baseline",
        gap: 10,
        minHeight: 48,
        paddingVertical: 11,
        ...row,
      })
      .children(
        Text(h, "bodyStrong")
          .style({ ...fill, fontWeight: "700" })
          .children(t(language, "details.activity.total")),
        Text(h, "body", "inkSecondary")
          .props({
            adjustsFontSizeToFit: true,
            minimumFontScale: 0.6,
            numberOfLines: 1,
          })
          .style({ flexShrink: 1 })
          .children(
            Text(h, "figure").style(text.figure).children(kcal),
            "\u00A0cal"
          )
      )
  );
};

/** Where the day stands against the usual movement. */
const Headline = (h: Look<Message>, { parts, profile }: Known) => {
  const { language } = h.reads.app;
  const { bonus, until, usual } = parts;
  const line = Text(h, "bodyStrong");
  const strong = (words: string) =>
    Text(h, "bodyStrong", "positiveText").children(words);

  if (bonus > 0) {
    return line.children(
      t(language, "details.activity.raised.before"),
      strong(
        t(language, "details.activity.raised.highlight", {
          kcal: formatKcal(bonus, language),
        })
      ),
      t(language, "details.activity.raised.after")
    );
  }

  if (until > 0) {
    const walk = walkText({ kcal: until, language, profile });

    return line.children(
      t(language, "details.activity.until.before"),
      strong(
        walk === null
          ? t(language, "details.activity.until.kcal", {
              kcal: formatKcal(until, language),
            })
          : t(language, "details.activity.until.walk", { walk })
      ),
      t(language, "details.activity.until.after")
    );
  }

  return line.children(
    t(language, "details.activity.beyond", {
      kcal: formatKcal(usual, language),
    })
  );
};

/** The day's movement, and the stretch past the usual where eating more begins. */
const Road = (h: Look<Message>, { done, usual }: Parts) => {
  const { color } = theme(h.reads.app.scheme);
  const span = Math.max(usual * 1.5, done, 1);
  const percent = (kcal: number): Native.Length => `${(kcal / span) * 100}%`;

  return h.view
    .style({
      backgroundColor: color.track,
      borderRadius: 999,
      flexDirection: "row",
      height: 10,
      overflow: "hidden",
    })
    .children(
      h.view.style({
        backgroundColor: color.positiveSoft,
        bottom: 0,
        left: percent(usual),
        position: "absolute",
        right: 0,
        top: 0,
      }),
      h.view.style({
        backgroundColor: color.positive,
        width: percent(Math.min(done, usual)),
      }),
      done > usual &&
        h.view.style({
          backgroundColor: color.positiveText,
          width: percent(done - usual),
        }),
      h.view.style({
        backgroundColor: color.card,
        bottom: 0,
        left: percent(usual),
        marginLeft: -1,
        position: "absolute",
        top: 0,
        width: 2,
      })
    );
};

/** What the watch says of today, over the two weeks it is compared with. */
const Watched = (
  h: Look<Message>,
  { known, summary }: { readonly known: Known; readonly summary: DaySummary }
) => {
  const { language, scheme } = h.reads.app;
  const { space } = theme(scheme);
  const { done, usual } = known.parts;
  const card = Card(h).style({ gap: 10, padding: space.lg });
  const average = formatKcal(usual, language);

  return [
    card.key("today").children(
      Headline(h, known),
      Road(h, known.parts),
      Text(h, "caption", "inkSecondary")
        .style({ marginTop: -4 })
        .children(
          t(language, "details.activity.movedOfUsual", {
            done: formatKcal(done, language),
            usual: average,
          })
        )
    ),
    card.key("fortnight").children(
      h.view
        .props({
          accessibilityLabel: t(language, "details.activity.averageLabel", {
            kcal: average,
          }),
          accessible: true,
        })
        .children(
          Text(h, "caption", "inkSecondary").children(
            t(language, "details.activity.average")
          ),
          Text(h, "body", "inkSecondary")
            .props({
              adjustsFontSizeToFit: true,
              minimumFontScale: 0.6,
              numberOfLines: 1,
            })
            .children(
              Text(h, "figure").children(average),
              t(language, "details.activity.perDay")
            )
        ),
      Fortnight(h, { props: { days: summary.recentActivity, done, usual } }),
      Arr.some(summary.recentActivity, ({ worn }) => !worn) &&
        Text(h, "caption", "inkSecondary")
          .style({ fontSize: 12 })
          .children(t(language, "details.activity.unwornDays"))
    ),
  ];
};

const burnKey = ({
  isOffered,
  isWatched,
}: {
  readonly isWatched: boolean;
  readonly isOffered: boolean;
}) => {
  if (isWatched) {
    return "details.activity.burnWatch";
  }

  return isOffered
    ? "details.activity.burnProfile"
    : "details.activity.burnTypicalDay";
};

/** How the goal is worked out, once asked. */
const Explanation = (
  h: Look<Message>,
  {
    isOffered,
    known: { parts, profile },
  }: { readonly known: Known; readonly isOffered: boolean }
) => {
  const { language, scheme } = h.reads.app;
  const { font, space } = theme(scheme);
  const { delta, isWatched, resting, usual } = parts;
  const paragraph = Text(h, "label", "inkSecondary").style(font.body);

  return h.view
    .style({
      gap: 8,
      marginLeft: space.lg,
      paddingBottom: 14,
      paddingRight: space.lg,
    })
    .children(
      paragraph.children(
        t(language, burnKey({ isOffered, isWatched }), {
          resting: formatKcal(resting, language),
          store: t(language, "details.activity.store"),
          usual: formatKcal(usual, language),
        })
      ),
      delta !== 0 &&
        paragraph.children(
          t(language, "details.activity.pace", {
            kcal: formatKcal(Math.abs(delta), language),
          })
        ),
      profile !== null &&
        paragraph.children(
          t(language, "details.activity.floorExplained", {
            kcal: formatKcal(MIN_BUDGET_KCAL[profile.sex], language),
          })
        ),
      isWatched &&
        paragraph.children(
          t(language, "details.activity.watchCredit", {
            kcal: formatKcal(100 * WATCH_CREDIT, language),
          })
        )
    );
};

/** Reads Health now, and says when it was last read. */
const ReadAgain = (
  h: Look<Message>,
  {
    isReading,
    now,
    readAt,
  }: {
    readonly isReading: boolean;
    readonly now: number;
    readonly readAt: number | null;
  }
) => {
  const { language, locale, scheme } = h.reads.app;
  const { color } = theme(scheme);
  const label = t(language, "details.activity.sync", {
    store: t(language, "details.activity.store"),
  });
  const when = readText({ language, locale, now, readAt });

  return Tap(h, {
    dim: false,
    disabled: isReading,
    id: "read",
    onPress: Message.PressedRead(),
    state: { busy: isReading },
  })
    .prop("accessibilityLabel", `${label}. ${when}`)
    .style({
      alignItems: "center",
      flexDirection: "row",
      gap: 10,
      minHeight: 48,
      paddingVertical: 11,
    })
    .children(
      h.view
        .style({ flex: 1 })
        .children(
          Text(h, "body", "accentText").children(label),
          Text(h, "caption", "inkSecondary").children(when)
        ),
      isReading &&
        ActivityIndicator(h, { props: { color: color.inkSecondary } })
    );
};

/**
 * The one page where the goal is explained, as the addition it is: a figure
 * nobody can trace is one nobody acts on.
 */
export const ActivityPage = Native.component({
  name: "ActivityPage",
  model: Schema.Struct({
    explained: Schema.Boolean,
    reading: Schema.Boolean,
    time: Schema.NullOr(PhoneTime),
    undoing: Schema.Boolean,
    undoFailed: Schema.Boolean,
  }),
  message: Message,
  queries: {
    ...personal,
    day: {
      query: SavedDay,
      args: ({ model, reads }) =>
        sheetOf({ date: model.time?.date, person: reads.person }),
      dropPrevious: true,
    },
    readAt: { query: HealthReadAt, args: () => ({}) },
  },
  reads: { app: Ambient, person: SignedIn },
}).make({
  init: () => ({
    explained: false,
    reading: false,
    time: null,
    undoFailed: false,
    undoing: false,
  }),
  update: {
    NotUndone: ($) => $.evolve({ undoFailed: true, undoing: false }),
    PressedClose: ($) => $.run(Router.Back.make({}).pipe(Command.asNoop)),
    PressedGoal: ($) => $.run(AppRoute.Profile.push().pipe(Command.asNoop)),
    PressedHow: ($) => $.evolve({ explained: (was) => !was }),
    PressedRead: ($) =>
      $.evolve({ reading: true }).run(
        ReadHealth.make().pipe(Command.map(() => Message.ReadIt()))
      ),
    PressedUndo: ($) =>
      $.evolve({ undoFailed: false, undoing: true }).run(
        GloupsUI.UndoReview.make({ input: { person: $.reads.person } }).pipe(
          Command.match({
            onFailure: () => Message.NotUndone(),
            onSuccess: () => Message.Undone(),
          })
        )
      ),
    ReadIt: ($) => $.evolve({ reading: false }),
    Ticked: ($, { time }) => $.evolve({ time: () => time }),
    Undone: ($) => $.evolve({ undoing: false }),
  },
  subscriptions: () => [ticking((time) => Message.Ticked({ time }))],
  view: (h, { explained, reading, time, undoFailed, undoing }) => {
    const { app, person } = h.reads;
    const { language, os, scheme } = app;
    const { font, space } = theme(scheme);
    const { shown, trouble } =
      time === null
        ? { shown: null, trouble: null }
        : readDay({ ...time, person, queries: h.queries });

    if (time === null || shown === null) {
      return trouble === null
        ? Sheet(h, { children: h.view, onClose: Message.PressedClose() })
        : Unavailable(h, { onClose: Message.PressedClose() });
    }

    const { body, summary } = shown;
    const known = { parts: partsOf(summary), profile: body.profile };
    // Android ships without Health Connect for now: without a store to connect,
    // no line may promise what a watch would add.
    const isOffered = os === "ios";
    const readAt = h.queries.readAt.pipe(AsyncResult.value, Option.getOrNull);

    return Sheet(h, {
      children: Scroll(h, { sheet: true }).children(
        Heading(h, "title")
          .style({ paddingHorizontal: space.xs })
          .children(
            t(language, "details.activity.title", {
              kcal: formatKcal(known.parts.goal, language),
            })
          ),
        Addition(h, { known, undoFailed, undoing }),
        ExpectingNote(h, body.profile),
        known.parts.isWatched && Watched(h, { known, summary }),
        !known.parts.isWatched &&
          isOffered &&
          Card(h)
            .style({ padding: space.lg })
            .children(
              Text(h, "label", "inkSecondary")
                .style(font.body)
                .children(t(language, "details.activity.noWatch"))
            ),
        Card(h).children(
          h.view.style(lineStyle(h, { isFirst: true })).children(
            ArrowRow(h, {
              id: "how",
              isOpen: explained,
              label: t(language, "details.activity.howCalculated"),
              onPress: Message.PressedHow(),
            })
          ),
          explained && Explanation(h, { isOffered, known }),
          h.view
            .style(lineStyle(h, { isFirst: false }))
            .children(SourcesLink(h, { props: { look: "row" } })),
          h.view.style(lineStyle(h, { isFirst: false })).children(
            ArrowRow(h, {
              id: "goal",
              label: t(language, "details.activity.changeGoal"),
              onPress: Message.PressedGoal(),
              tone: "accentText",
            })
          ),
          isOffered &&
            h.view
              .style(lineStyle(h, { isFirst: false }))
              .children(
                ReadAgain(h, { isReading: reading, now: time.now, readAt })
              )
        )
      ),
      onClose: Message.PressedClose(),
    });
  },
});
