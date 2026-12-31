import { ActivityIndicator } from "@effect/ui-native/kit/ActivityIndicator";
import { RefreshControl } from "@effect/ui-native/kit/RefreshControl";
import { VirtualList } from "@effect/ui-native/kit/VirtualList";
import * as Native from "@effect/ui-native/Native";
import { GloupsUI } from "@gloups/client/GloupsUI";
import type { Entry } from "@gloups/client/Outbox";
import { shownBody } from "@gloups/client/overlay";
import { SavedDay } from "@gloups/client/saved";
import type { BodyState } from "@gloups/domain/Body/Body.state";
import { DayId } from "@gloups/domain/Day/Day.id";
import type { ProductView } from "@gloups/domain/rules/product";
import * as Arr from "effect/Array";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";
import * as Command from "effect/ui/Command";
import * as Router from "effect/ui/Router";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import { LONGEST_SEARCH, SearchNames } from "#catalogue/queries/SearchNames";
import { Rows } from "#days/components/DayGroup";
import { Nothing } from "#days/components/Nothing";
import { ProductRow } from "#days/components/ProductRow";
import { personal, troubleOf } from "#days/day";
import {
  canLoadMore,
  dayLabel,
  journalOf,
  objectiveOf,
  type PastDay,
  touchedSince,
} from "#days/past";
import { formatKcal } from "#format/format";
import { t } from "#i18n/index";
import { beside } from "#kit/beside";
import { Button } from "#kit/Button";
import { Glass } from "#kit/Glass";
import { Icon } from "#kit/Icon";
import { Scroll } from "#kit/Scroll";
import { SearchField } from "#kit/SearchField";
import { Tap } from "#kit/Tap";
import { Eyebrow, Heading, Text } from "#kit/Text";
import { type Look, theme } from "#kit/theme";
import { LARGEST_IN_BAR } from "#kit/typography";
import { SignedIn } from "#session/components/SignedIn";
import { PhoneTime, ticking } from "#sync/clock";

import { DayTotal } from "../cards/DayTotal.ts";
import { MealCard } from "../cards/MealCard.ts";
import { AppRoute } from "../routes.ts";

const Message = UiSchema.TaggedEnum({
  Ticked: { time: PhoneTime },
  /** What waits on this phone has something new. */
  Changed: {},
  Answered: { waiting: Schema.Boolean },
  Searched: { query: Schema.String },
  NearedEnd: {},
  Pulled: {},
  PressedRetry: {},
  PressedBack: {},
  OpenedDay: { date: Schema.String },
  OpenedMeal: { date: Schema.String, id: Schema.String },
  OpenedProduct: { barcode: Schema.String },
});
type Message = typeof Message.Type;

/** Fewer letters name too much: the whole journal is the right answer to them. */
const LETTERS = 2;
/** How many products a search shows over the meals. */
const PRODUCTS = 4;
/** How many days before the last one the days before are asked for. */
const AHEAD = 4;

/**
 * What the server is asked for: blank is every day. Never null, as the Today
 * tab asks for them: they would share one list, and pulling or searching here
 * would take from the tab the days it has loaded.
 */
const wordsOf = (query: string): string =>
  query.length >= LETTERS ? Str.slice(0, 80)(query) : "";

const backBar = (h: Look<Message>) => {
  const { insets, language, scheme } = h.reads.app;
  const { color, space } = theme(scheme);

  return h.view
    .style({
      paddingHorizontal: space.screen,
      paddingTop: insets.top + space.xs,
    })
    .children(
      Tap(h, { id: "back", onPress: Message.PressedBack() })
        .prop("accessibilityLabel", t(language, "common.back"))
        .style({ alignSelf: "flex-start" })
        .children(
          Glass(h, { fallback: color.card, interactive: true })
            .style({
              alignItems: "center",
              borderRadius: 22,
              flexDirection: "row",
              gap: 2,
              height: 44,
              paddingLeft: 10,
              paddingRight: 16,
            })
            .children(
              Icon({
                color: color.ink,
                name: "back",
                size: 17,
                weight: "bold",
              }),
              Text(h, "body")
                .prop("maxFontSizeMultiplier", LARGEST_IN_BAR)
                .children(t(language, "common.back"))
            )
        )
    );
};

/** The products the words name too, over the meals. */
const Products = (h: Look<Message>, products: readonly ProductView[]) => {
  const { language, scheme } = h.reads.app;
  const { space } = theme(scheme);

  return h.view
    .key("products")
    .style({ paddingBottom: space.xl })
    .children(
      h.view
        .style({
          justifyContent: "center",
          minHeight: 44,
          paddingHorizontal: space.lg,
        })
        .children(Eyebrow(h).children(t(language, "logging.products.title"))),
      Rows(
        h,
        Arr.map(products, (product) => ({
          key: product.barcode,
          row: ProductRow(h, {
            onOpen: Message.OpenedProduct({ barcode: product.barcode }),
            product,
          }),
        }))
      )
    );
};

/** A day: its name, what it came to, and its meals on a card. */
const Day = (
  h: Look<Message>,
  {
    day: { date, meals, totalKcal },
    objective,
    time,
  }: {
    readonly day: PastDay;
    readonly objective: number | undefined;
    readonly time: PhoneTime;
  }
) => {
  const { language, scheme } = h.reads.app;
  const { color, space } = theme(scheme);
  const label = dayLabel({ date, language, time });
  const kcal = formatKcal(totalKcal, language);
  const row = {
    alignItems: "center",
    flexDirection: "row",
    gap: space.sm,
    minHeight: 44,
    paddingLeft: space.lg,
  } as const;
  const heading = [
    h.view
      .style({
        alignItems: "center",
        columnGap: space.sm,
        flex: 1,
        ...beside(h).row,
      })
      .children(
        Eyebrow(h).style(beside(h).fill).children(label),
        DayTotal(h, { objective, total: totalKcal })
      ),
  ];

  return h.view.style({ paddingBottom: space.xl }).children(
    date === time.date
      ? // Today has no page of its own to open: it is the tab below.
        h.view.style({ ...row, paddingRight: space.lg }).children(heading)
      : Tap(h, { id: `day:${date}`, onPress: Message.OpenedDay({ date }) })
          .props({
            accessibilityHint: t(language, "logging.history.openDay"),
            accessibilityLabel:
              objective === undefined
                ? t(language, "logging.history.dayLabel", { kcal, label })
                : t(language, "logging.history.dayLabelGoal", {
                    goal: formatKcal(objective, language),
                    kcal,
                    label,
                  }),
          })
          .style({ ...row, paddingRight: space.sm })
          .children(
            heading,
            Icon({
              color: color.inkTertiary,
              name: "chevron",
              size: 13,
              weight: "bold",
            })
          ),
    Rows(
      h,
      Arr.map(meals, (meal) => ({
        key: meal.id,
        row: MealCard(h, {
          meal,
          onOpen: Message.OpenedMeal({ date, id: meal.id }),
        }),
      }))
    )
  );
};

/** Under the list: no network, or a server that broke. */
const Trouble = (h: Look<Message>, isOffline: boolean) => {
  const { insets, language, scheme } = h.reads.app;
  const { color, radius, space } = theme(scheme);
  const bottom = insets.bottom + space.md;

  return isOffline
    ? h.view
        .key("offline")
        .style({
          alignItems: "center",
          backgroundColor: color.card,
          borderRadius: radius.card,
          flexDirection: "row",
          gap: space.md,
          marginBottom: bottom,
          marginHorizontal: space.screen,
          padding: space.lg,
        })
        .children(
          Icon({ color: color.inkSecondary, name: "offline", size: 20 }),
          Text(h, "caption", "inkSecondary")
            .style({ flex: 1 })
            .children(t(language, "logging.history.offline"))
        )
    : h.view
        .key("broken")
        .style({ paddingBottom: bottom, paddingHorizontal: space.screen })
        .children(
          Button(h, {
            id: "retry",
            label: t(language, "common.retry"),
            onPress: Message.PressedRetry(),
            variant: "secondary",
          })
        );
};

interface Found {
  readonly days: readonly PastDay[];
  readonly products: readonly ProductView[];
  readonly body: BodyState;
  readonly time: PhoneTime;
  readonly ended: boolean;
  readonly isLoading: boolean;
  readonly refreshing: boolean;
}

/** What was found, whose next days come before the last one is on screen. */
const Results = (
  h: Look<Message>,
  { body, days, ended, isLoading, products, refreshing, time }: Found
) => {
  const { language, scheme } = h.reads.app;
  const { color, space } = theme(scheme);

  return VirtualList(h, {
    onEmit: {
      Scrolled: ({ atEnd, last }) =>
        atEnd || last >= days.length - AHEAD ? Message.NearedEnd() : undefined,
    },
    props: {
      itemSize: 132,
      keys: Arr.map(days, ({ date }) => date),
      sizes: Arr.map(days, ({ meals }) => 68 + 64 * meals.length),
    },
    view: (list) =>
      list
        .list(
          Scroll(h, { sheet: true })
            .prop("keyboardDismissMode", "on-drag")
            .contentContainerStyle({ paddingTop: space.xs })
        )
        .children(
          RefreshControl(h)
            .refreshing(refreshing)
            .style({ colors: [color.accent], tintColor: color.accent })
            .on("refresh", Message.Pulled()),
          Arr.isReadonlyArrayNonEmpty(products) && Products(h, products),
          Arr.map(list.items, (index) => {
            const day = Arr.getUnsafe(days, index);

            return list.item({
              element: Day(h, {
                day,
                objective: objectiveOf({ body, date: day.date, now: time.now }),
                time,
              }).key(day.date),
              index,
            });
          }),
          isLoading &&
            ActivityIndicator(h, { props: { color: color.accent } })
              .key("loading")
              .style({ alignSelf: "center", marginBottom: 20 }),
          // Under two days the end is plain to see.
          ended &&
            days.length > 2 &&
            Text(h, "caption", "inkSecondary")
              .key("end")
              .style({ marginBottom: 20, textAlign: "center" })
              .children(t(language, "logging.history.end"))
        ),
  });
};

/** The whole journal, searched by the name of a meal, a food or a product. */
export const HistoryPage = Native.component({
  name: "HistoryPage",
  model: Schema.Struct({
    query: Schema.String,
    refreshing: Schema.Boolean,
    time: Schema.NullOr(PhoneTime),
    /** The days this phone wrote to since the page was drawn. */
    touched: Schema.Array(DayId),
  }),
  message: Message,
  queries: {
    body: personal.body,
    history: {
      query: GloupsUI.MealHistory,
      args: ({ model }) => ({ input: { words: wordsOf(model.query) } }),
      // Another search's meals under these words would mislead.
      dropPrevious: true,
      onChange: ({ waiting }) => Message.Answered({ waiting }),
    },
    outbox: { ...personal.outbox, onChange: () => Message.Changed() },
    products: {
      query: SearchNames,
      args: ({ model, reads }) =>
        model.query.length < LETTERS
          ? undefined
          : {
              language: reads.app.language,
              text: Str.slice(0, LONGEST_SEARCH)(model.query),
            },
      dropPrevious: true,
    },
    /** The search is an answer of a moment ago: these days are followed. */
    sheets: {
      queryMany: SavedDay,
      args: ({ model }) => Arr.map(model.touched, (day) => ({ day })),
    },
  },
  reads: { app: Ambient, person: SignedIn },
}).make({
  init: () => ({ query: "", refreshing: false, time: null, touched: [] }),
  update: {
    Answered: ($, { waiting }) =>
      waiting ? $.model : $.evolve({ refreshing: false }),
    Changed: ($) =>
      $.evolve({
        touched: (touched) =>
          touchedSince({ outbox: $.queries.outbox, touched }),
      }),
    NearedEnd: ($) =>
      canLoadMore($.queries.history) ? $.loadMore("history") : $.model,
    OpenedDay: ($, { date }) =>
      $.run(AppRoute.Day.push({ params: { date } }).pipe(Command.asNoop)),
    OpenedMeal: ($, { date, id }) =>
      $.run(
        AppRoute.Meal.push({ params: { id }, search: { date } }).pipe(
          Command.asNoop
        )
      ),
    OpenedProduct: ($, { barcode }) =>
      $.run(
        AppRoute.Product.push({ search: { barcode } }).pipe(Command.asNoop)
      ),
    PressedBack: ($) => $.run(Router.Back.make({}).pipe(Command.asNoop)),
    PressedRetry: ($) => $.reset("history"),
    Pulled: ($) => $.evolve({ refreshing: true }).reset("history"),
    Searched: ($, { query }) => $.evolve({ query, refreshing: false }),
    Ticked: ($, { time }) => $.evolve({ time: () => time }),
  },
  subscriptions: () => [ticking((time) => Message.Ticked({ time }))],
  view: (h, { query, refreshing, time }) => {
    const { app, person } = h.reads;
    const { language, scheme } = app;
    const { color, space } = theme(scheme);
    const { body, history, outbox, products, sheets } = h.queries;
    const entries: readonly Entry[] = outbox.pipe(
      AsyncResult.value,
      Option.match({ onNone: () => [], onSome: (one) => one.entries })
    );
    const answer = AsyncResult.value(history);
    const trouble = troubleOf(history);
    const named = Option.match(answer, {
      onNone: () => [],
      onSome: ({ items }) =>
        Arr.flatMap(items, ({ meals }) => Arr.map(meals, ({ id }) => id)),
    });
    const journal = journalOf({
      entries,
      history,
      // Only the server knows which meals the words name.
      ...(Str.isNonEmpty(wordsOf(query)) && {
        isShown: ({ id }: { readonly id: string }) => Arr.contains(named, id),
      }),
      sheets,
    });
    const found = products.pipe(
      AsyncResult.value,
      Option.getOrElse(() => []),
      Arr.take(PRODUCTS)
    );
    const isEmpty =
      Arr.isReadonlyArrayEmpty(journal.days) && Arr.isReadonlyArrayEmpty(found);

    const results = () => {
      if (time === null || (Option.isNone(answer) && trouble === null)) {
        return h.view
          .style({ alignItems: "center", flex: 1, paddingTop: 40 })
          .children(ActivityIndicator(h, { props: { color: color.accent } }));
      }

      if (!isEmpty) {
        return Results(h, {
          ...journal,
          body: shownBody({
            entries,
            person,
            sheet: AsyncResult.value(body),
          }),
          products: found,
          refreshing,
          time,
        });
      }

      return h.view.style({ flex: 1 }).children(
        // What was not read cannot be said not to be there.
        Option.isSome(answer) &&
          Nothing(h, {
            body:
              query === ""
                ? t(language, "logging.history.emptyBody")
                : t(language, "logging.history.notFoundBody", { query }),
            size: 56,
            title: t(
              language,
              query === ""
                ? "logging.history.emptyTitle"
                : "logging.history.notFoundTitle"
            ),
            top: 40,
          })
      );
    };

    return h.view
      .style({ backgroundColor: color.background, flex: 1 })
      .children(
        backBar(h),
        h.view
          .style({
            gap: space.sm,
            paddingHorizontal: space.screen,
            paddingVertical: space.sm,
          })
          .children(
            Heading(h, "title").children(t(language, "logging.history.title")),
            SearchField(h, {
              onEmit: { Searched: (searched) => Message.Searched(searched) },
              props: {
                autoFocus: true,
                placeholder: t(language, "logging.history.searchPlaceholder"),
              },
            })
          ),
        results(),
        trouble !== null && Trouble(h, trouble === "network")
      );
  },
});
