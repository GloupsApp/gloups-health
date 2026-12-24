import { ActivityIndicator } from "@effect/ui-native/kit/ActivityIndicator";
import * as Alert from "@effect/ui-native/kit/Alert";
import * as Dimensions from "@effect/ui-native/kit/Dimensions";
import { KeyboardAvoidingView } from "@effect/ui-native/kit/KeyboardAvoidingView";
import * as Native from "@effect/ui-native/Native";
import { shownFavorites } from "@gloups/client/overlay";
import {
  SavedDay,
  SavedFavorites,
  SavedHabits,
  SavedMe,
} from "@gloups/client/saved";
import { entriesOf, Waiting } from "@gloups/client/waiting";
import { dateOf, dayOf } from "@gloups/domain/Day/Day.id";
import { DayMeal } from "@gloups/domain/Day/Meal";
import {
  type FavoritesState,
  MAX_FAVORITES,
} from "@gloups/domain/Kitchen/Favorites.state";
import type { PersonId } from "@gloups/domain/Person.id";
import { dayKey, IsoDate } from "@gloups/domain/rules/calendar";
import type { Language } from "@gloups/domain/rules/language";
import { totalsOf } from "@gloups/domain/rules/meal";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Predicate from "effect/Predicate";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as Command from "effect/ui/Command";
import * as Component from "effect/ui/Component";
import * as Router from "effect/ui/Router";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import { MealPhoto } from "#cards/MealPhoto";
import { Unpin, UnpinLive } from "#favorites/commands";
import { formatCalories } from "#format/format";
import { t } from "#i18n/index";
import { BottomSheet } from "#kit/BottomSheet";
import { Button } from "#kit/Button";
import { DishArt } from "#kit/DishArt";
import { Glass } from "#kit/Glass";
import { Group } from "#kit/Group";
import { Icon } from "#kit/Icon";
import { keyboardOffset } from "#kit/keyboard";
import { sheetTop } from "#kit/Sheet";
import { Tap } from "#kit/Tap";
import { Text } from "#kit/Text";
import { type Look, theme } from "#kit/theme";
import { Toasts, ToastsMessage } from "#kit/Toasts";
import * as Meals from "#meals/commands";
import { rule } from "#meals/components/look";
import { MealEditor } from "#meals/components/MealEditor";
import { seek, type Sought } from "#meals/find";
import { LogKnown, Told } from "#meals/log-known";
import { answers, mealsOf, sheetOf } from "#meals/saved";
import { again } from "#meals/usual";
import { type Action, showActionSheet } from "#native/ActionSheet";
import { SignedIn } from "#session/components/SignedIn";
import { PhoneTime, ticking } from "#sync/clock";

import { AppRoute } from "../routes.ts";

const Message = UiSchema.TaggedEnum({
  Ticked: { at: PhoneTime },
  ReadHabits: {},
  Resized: { width: Schema.Finite },
  Moving: { date: IsoDate },
  PressedClose: {},
  PressedPhoto: {},
  PressedMenu: {},
  ClosedMenu: {},
  /** What was picked in the menu, null for nothing. */
  Picked: { action: Schema.NullOr(Schema.String) },
  PressedPin: { itemId: Schema.NullOr(Schema.String) },
  Pinned: {},
  FailedPin: {},
  ClosedCorrection: {},
  PressedRepeat: {},
  /** `told` is for a toast, once the page is gone. */
  Left: { told: Told },
  FailedRepeat: {},
  AnsweredDelete: { deletes: Schema.Boolean },
  FailedDelete: {},
});
type Message = typeof Message.Type;

const ActionArgs = Schema.Struct({
  id: Schema.String,
  label: Schema.String,
  destructive: Schema.optional(Schema.Boolean),
});

/** The system's own menu, on iOS. */
const ShowMenu = Command.make(
  "meal.showMenu",
  { args: { actions: Schema.Array(ActionArgs), cancel: Schema.String } },
  (menu) =>
    Effect.map(showActionSheet(menu), (action) => Message.Picked({ action }))
);

const back = Router.Back.make({}).pipe(Command.asNoop);

const HERO = 250;

/** What was pinned from here: the whole meal without an `itemId`. */
const pinnedFrom = (
  { favorites }: FavoritesState,
  {
    itemId,
    mealId,
  }: { readonly itemId: string | null; readonly mealId: string }
) =>
  Arr.findFirst(favorites, ({ kind, sourceItemId, sourceMealId }) =>
    itemId === null
      ? kind === "meal" && sourceMealId === mealId
      : kind === "food" && sourceItemId === itemId
  );

/** Keeps the meal or one of its foods as a favourite, or stops. Null past what a list can hold. */
const toggledPin = (
  {
    favorites,
    meal,
    person,
  }: {
    readonly favorites: FavoritesState;
    readonly meal: DayMeal;
    readonly person: PersonId;
  },
  itemId: string | null
) => {
  const toMessage = Command.match({
    onFailure: () => Message.FailedPin(),
    onSuccess: () => Message.Pinned(),
  });
  const pinned = pinnedFrom(favorites, { itemId, mealId: meal.id });

  if (Option.isSome(pinned)) {
    return Unpin.make({ favoriteId: pinned.value.id, person }).pipe(toMessage);
  }

  return favorites.favorites.length < MAX_FAVORITES
    ? Meals.Pin.make({ itemId, meal, person }).pipe(toMessage)
    : null;
};

type Seeking = Parameters<typeof seek>[0];

/** What the queries say of the meal. */
const soughtIn = ({
  model: { at },
  props: { id },
  queries: { days, me, outbox },
}: {
  readonly model: { readonly at: PhoneTime | null };
  readonly props: { readonly id: string };
  readonly queries: Pick<Seeking, "days" | "outbox"> & {
    readonly me: Parameters<typeof answers>[0];
  };
}) =>
  seek({ days, mealId: id, now: at?.now ?? 0, online: answers(me), outbox });

interface Kept {
  readonly queries: {
    readonly favorites: AsyncResult.AsyncResult<
      {
        readonly state: Option.Option<FavoritesState>;
        readonly cursor: number;
      },
      unknown
    >;
    readonly outbox: Seeking["outbox"];
  };
  readonly reads: { readonly person: PersonId };
}

const favoritesIn = ({
  queries: { favorites, outbox },
  reads: { person },
}: Kept) => ({
  favorites: shownFavorites({
    entries: entriesOf(outbox),
    person,
    sheet: sheetOf(favorites),
  }),
  person,
});

/** Logs the meal again, now, as the same kind of meal. */
const repeated = (
  {
    queries: { me },
    reads: {
      app: { language },
      person,
    },
  }: {
    readonly queries: { readonly me: Parameters<typeof answers>[0] };
    readonly reads: {
      readonly app: { readonly language: Language };
      readonly person: PersonId;
    };
  },
  meal: DayMeal
) =>
  LogKnown.make({
    known: again(meal),
    language,
    mealType: meal.mealType,
    online: answers(me),
    person,
  }).pipe(
    Command.match({
      onFailure: () => Message.FailedRepeat(),
      onSuccess: (told) => Message.Left({ told }),
    })
  );

/** The days to look on: the one it was opened for, or else the one that holds it. */
const datesOf = ({
  model: { at, dates },
  props: { id },
  queries: { habits },
}: {
  readonly model: {
    readonly at: PhoneTime | null;
    readonly dates: readonly string[];
  };
  readonly props: { readonly id: string };
  readonly queries: { readonly habits: Parameters<typeof mealsOf>[0] };
}): readonly string[] => {
  if (Arr.isReadonlyArrayNonEmpty(dates) || at === null) {
    return dates;
  }

  const meals = mealsOf(habits);

  return Arr.findFirst(meals, (meal) => meal.id === id).pipe(
    Option.map(({ date }) => [date]),
    // An old link may name one the habits no longer hold.
    Option.getOrElse(() =>
      AsyncResult.isInitial(habits) ? [] : [dayKey(at.now, at.zone)]
    )
  );
};

/** The rare things to do with a meal; deleting sits apart at the end. */
const actionsOf = ({
  at,
  favorites,
  language,
  meal,
}: {
  readonly at: PhoneTime | null;
  readonly favorites: FavoritesState;
  readonly language: Language;
  readonly meal: DayMeal;
  readonly person: PersonId;
}): Action[] => {
  const isPinned = Option.isSome(
    pinnedFrom(favorites, { itemId: null, mealId: meal.id })
  );
  const isToday =
    at !== null && dayKey(meal.eatenAt, at.zone) === dayKey(at.now, at.zone);

  return [
    {
      id: "pin",
      label: t(
        language,
        isPinned ? "logging.meal.menu.unpin" : "logging.meal.menu.pin"
      ),
    },
    ...(isToday
      ? [{ id: "again", label: t(language, "logging.meal.menu.again") }]
      : []),
    { id: "correct", label: t(language, "logging.mealResult.correct") },
    { id: "coach", label: t(language, "logging.meal.menu.coach") },
    {
      destructive: true,
      id: "delete",
      label: t(language, "logging.meal.menu.delete"),
    },
  ];
};

const alerted = (title: string, message: string) =>
  Alert.Alert.make({ message, title }).pipe(Command.asNoop);

/** The big picture of the meal, cut to the top of the sheet. */
const Hero = (
  h: Look<Message>,
  { meal, width }: { readonly meal: DayMeal; readonly width: number }
) => {
  const { language, scheme } = h.reads.app;
  const { color, radius, space } = theme(scheme);
  const { mealType, photos, source, title } = meal;
  const [photo] = photos;
  const count = photos.length;

  return h.view
    .style({
      alignItems: "center",
      backgroundColor: color.surface,
      height: HERO,
      justifyContent: "center",
      overflow: "hidden",
    })
    .children(
      Tap(h, {
        dim: false,
        disabled: photo === undefined,
        id: "photo",
        onPress: Message.PressedPhoto(),
      })
        .props({
          accessibilityLabel:
            count > 1
              ? t(language, "logging.meal.photosLabel", { count })
              : t(language, "logging.productScreen.enlarge"),
          // A drawing leads nowhere.
          accessible: photo !== undefined,
        })
        .children(
          photo === undefined
            ? DishArt(h, { mealType, radius: 0, size: HERO - 40, title })
            : MealPhoto(h, {
                mealType,
                photo,
                radius: 0,
                size: width,
                source,
                title,
              })
        ),
      count > 1 &&
        Glass(h)
          .style({
            borderRadius: radius.pill,
            bottom: 26 + space.md,
            left: space.screen,
            paddingHorizontal: 11,
            paddingVertical: 7,
            pointerEvents: "none",
            position: "absolute",
          })
          .children(
            Text(h, "meta").children(
              t(language, "logging.meal.photos", { count })
            )
          )
    );
};

/** A round control over the picture. */
const Corner = (
  h: Look<Message>,
  {
    busy = false,
    icon,
    label,
    onPress,
    size,
  }: {
    readonly icon: "close" | "more";
    readonly size: number;
    readonly label: string;
    readonly busy?: boolean;
    readonly onPress: Message;
  }
) => {
  const { color } = theme(h.reads.app.scheme);

  return Tap(h, {
    dim: false,
    disabled: busy,
    id: icon,
    onPress,
    state: { busy },
  })
    .prop("accessibilityLabel", label)
    .children(
      Glass(h, { interactive: true })
        .style({
          alignItems: "center",
          borderRadius: 22,
          height: 44,
          justifyContent: "center",
          width: 44,
        })
        .children(
          busy
            ? ActivityIndicator(h, { props: { color: color.inkSecondary } })
            : Icon({ color: color.ink, name: icon, size, weight: "bold" })
        )
    );
};

/** The same menu where the system has none to slide up. */
const Menu = (h: Look<Message>, actions: readonly Action[]) => {
  const { language, scheme } = h.reads.app;
  const { color, space } = theme(scheme);

  return BottomSheet(h, {
    background: color.background,
    children: Group(h)
      .style({ paddingLeft: space.lg })
      .children(
        Arr.map(actions, ({ destructive, id, label }, index) =>
          Tap(h, {
            id: `menu:${id}`,
            onPress: Message.Picked({ action: id }),
          })
            .key(id)
            .style({
              ...rule(h, index > 0),
              justifyContent: "center",
              minHeight: 50,
              paddingRight: space.lg,
            })
            .children(
              Text(h, "body", destructive === true ? "danger" : "ink").children(
                label
              )
            )
        )
      ),
    onClose: Message.ClosedMenu(),
    title: t(language, "logging.meal.more"),
  });
};

/** In place of a meal that is not there, or not yet. */
const Missing = (h: Look<Message>, { absence, plate }: Sought) => {
  const { language, scheme } = h.reads.app;
  const { color, space } = theme(scheme);
  const isAwaited = Predicate.isTagged(plate, "Absent")
    ? absence === "looking"
    : true;

  return isAwaited
    ? h.view
        .style({
          alignItems: "center",
          backgroundColor: color.background,
          flex: 1,
          justifyContent: "center",
        })
        .children(ActivityIndicator(h, { props: { color: color.accent } }))
    : h.view
        .style({
          backgroundColor: color.background,
          flex: 1,
          gap: 14,
          padding: space.screen,
          paddingTop: 40,
        })
        .children(
          Text(h, "heading").children(
            absence === "gone"
              ? t(language, "logging.meal.gone")
              : t(language, "logging.productScreen.errorTitle")
          ),
          Button(h, {
            id: "journal",
            label: t(language, "logging.meal.backToJournal"),
            onPress: Message.PressedClose(),
            variant: "secondary",
          })
        );
};

/** A meal of the journal: everything about it can still be put right. */
const Page = Native.component({
  name: "MealPage",
  props: Schema.Struct({
    ...AppRoute.routes.Meal.params,
    ...AppRoute.routes.Meal.search,
  }),
  model: Schema.Struct({
    at: Schema.NullOr(PhoneTime),
    /** The days it may be on: two while it moves. */
    dates: Schema.Array(IsoDate),
    width: Schema.Finite,
    menu: Schema.Boolean,
    correcting: Schema.Boolean,
    repeating: Schema.Boolean,
    /** Whether a star is on its way: a second press comes before it is drawn. */
    pinning: Schema.Boolean,
    failed: Schema.Boolean,
    /** The meal being deleted, still shown while its sheet closes. */
    leaving: Schema.NullOr(DayMeal),
  }),
  message: Message,
  reads: { app: Ambient, person: SignedIn },
  queries: {
    days: {
      queryMany: SavedDay,
      args: ({ model, reads }) =>
        Arr.map(model.dates, (date) => ({ day: dayOf(reads.person, date) })),
    },
    favorites: {
      query: SavedFavorites,
      args: ({ reads }) => ({ person: reads.person }),
    },
    habits: {
      query: SavedHabits,
      args: ({ reads }) => ({ person: reads.person }),
      onChange: () => Message.ReadHabits(),
    },
    me: { query: SavedMe, args: ({ reads }) => ({ person: reads.person }) },
    outbox: { query: Waiting, args: () => ({}) },
  },
}).make({
  init: ($) => ({
    at: null,
    correcting: false,
    dates: $.props.date === undefined ? [] : [$.props.date],
    failed: false,
    leaving: null,
    menu: false,
    pinning: false,
    repeating: false,
    width: 0,
  }),
  subscriptions: () => [
    ticking((at) => Message.Ticked({ at })),
    Dimensions.onChange(({ window }) =>
      Message.Resized({ width: window.width })
    ),
  ],
  update: {
    AnsweredDelete: ($, { deletes }) => {
      const { day, plate } = soughtIn($);

      return deletes && day !== null && Predicate.isTagged(plate, "Meal")
        ? $.evolve({ leaving: () => plate.meal }).run(
            Meals.DeleteMeal.make({
              day,
              language: $.reads.app.language,
              meal: plate.meal,
            }).pipe(
              Command.match({
                onFailure: () => Message.FailedDelete(),
                onSuccess: (told) => Message.Left({ told }),
              })
            )
          )
        : $.model;
    },
    ClosedCorrection: ($) => $.evolve({ correcting: false }),
    ClosedMenu: ($) => $.evolve({ menu: false }),
    FailedDelete: ($) =>
      $.evolve({ leaving: () => null }).run(
        alerted(
          t($.reads.app.language, "logging.meal.deleteFailedTitle"),
          t($.reads.app.language, "logging.meal.deleteFailedBody")
        )
      ),
    FailedPin: ($) => $.evolve({ failed: true, pinning: false }),
    FailedRepeat: ($) =>
      $.evolve({ repeating: false }).run(
        alerted(
          t($.reads.app.language, "logging.meal.repeatFailedTitle"),
          t($.reads.app.language, "logging.meal.repeatFailedBody")
        )
      ),
    Left: ($, { told }) =>
      $.send(Toasts, ToastsMessage.Shown({ toast: told })).run(back),
    Moving: ($, { date }) =>
      $.evolve({ dates: (dates) => Arr.dedupe([date, ...dates]) }),
    Picked: ($, { action }) => {
      const { plate } = soughtIn($);
      const { language } = $.reads.app;
      const closed = $.evolve({ menu: false });

      if (action === null || !Predicate.isTagged(plate, "Meal")) {
        return closed;
      }

      const { meal } = plate;

      switch (action) {
        case "pin": {
          const pin = toggledPin({ ...favoritesIn($), meal }, null);

          if ($.model.pinning) {
            return closed;
          }

          return pin === null
            ? $.evolve({ failed: true, menu: false })
            : $.evolve({ failed: false, menu: false, pinning: true }).run(pin);
        }
        case "again":
          return $.model.repeating
            ? closed
            : $.evolve({ menu: false, repeating: true }).run(repeated($, meal));
        case "correct":
          return $.evolve({ correcting: true, menu: false });
        // The question is written, not sent: one is spent only on send.
        case "coach":
          return closed.run(
            AppRoute.Coach.push({
              search: {
                ask: t(language, "logging.meal.coachQuestion", {
                  calories: formatCalories(totalsOf(meal).totalKcal, language),
                  title: meal.title,
                }),
              },
            }).pipe(Command.asNoop)
          );
        case "delete":
          return closed.run(
            Alert.Alert.make({
              buttons: [
                {
                  id: "cancel",
                  style: "cancel",
                  text: t(language, "common.cancel"),
                },
                {
                  id: "delete",
                  style: "destructive",
                  text: t(language, "common.delete"),
                },
              ],
              message: t(language, "logging.meal.deleteBody"),
              title: t(language, "logging.meal.deleteTitle"),
            }).pipe(
              Command.map((pressed) =>
                Message.AnsweredDelete({
                  deletes: Result.getOrUndefined(pressed) === "delete",
                })
              )
            )
          );
        default:
          return closed;
      }
    },
    Pinned: ($) => $.evolve({ pinning: false }),
    PressedClose: ($) => $.run(back),
    PressedMenu: ($) => {
      const { plate } = soughtIn($);
      const { language, os } = $.reads.app;

      if (os !== "ios") {
        return $.evolve({ menu: true });
      }

      return Predicate.isTagged(plate, "Meal")
        ? $.run(
            ShowMenu.make({
              actions: actionsOf({
                ...favoritesIn($),
                at: $.model.at,
                language,
                meal: plate.meal,
              }),
              cancel: t(language, "common.cancel"),
            })
          )
        : $.model;
    },
    PressedPhoto: ($) => {
      const { plate } = soughtIn($);

      return Predicate.isTagged(plate, "Meal")
        ? $.run(
            AppRoute.Photo.push({
              params: { id: plate.meal.id },
              search: { photos: plate.meal.photos },
            }).pipe(Command.asNoop)
          )
        : $.model;
    },
    PressedPin: ($, { itemId }) => {
      const { plate } = soughtIn($);
      const pin = Predicate.isTagged(plate, "Meal")
        ? toggledPin({ ...favoritesIn($), meal: plate.meal }, itemId)
        : null;

      if ($.model.pinning) {
        return $.model;
      }

      return pin === null
        ? $.evolve({ failed: true })
        : $.evolve({ failed: false, pinning: true }).run(pin);
    },
    PressedRepeat: ($) => {
      const { plate } = soughtIn($);

      return $.model.repeating || !Predicate.isTagged(plate, "Meal")
        ? $.model
        : $.evolve({ repeating: true }).run(repeated($, plate.meal));
    },
    ReadHabits: ($) => ({ ...$.model, dates: datesOf($) }),
    Resized: ($, { width }) => $.evolve({ width }),
    Ticked: ($, { at }) => {
      const ticked = { ...$.model, at };

      return { ...ticked, dates: datesOf({ ...$, model: ticked }) };
    },
  },
  view: (h, model) => {
    const { app, person } = h.reads;
    const { language, scheme } = app;
    const { color, space } = theme(scheme);
    const { at, correcting, menu, repeating, width } = model;
    const sought = soughtIn({ model, props: h.props, queries: h.queries });
    const { plate, reread, state } = sought;
    const meal = Predicate.isTagged(plate, "Meal") ? plate.meal : model.leaving;
    const [date] = model.dates;

    if (at === null || meal === null || date === undefined) {
      return Missing(h, sought);
    }

    const day = sought.day ?? dayOf(person, date);
    const { favorites } = favoritesIn({ queries: h.queries, reads: h.reads });
    const isToday = dayKey(meal.eatenAt, at.zone) === dayKey(at.now, at.zone);
    // The menu holds the sentence correction, so its wait shows on the button.
    const busy = reread?.kind === "whole" && reread.state === "going";

    const page = h.view
      .style({ backgroundColor: color.background, flex: 1 })
      .children(
        MealEditor(h, {
          key: meal.id,
          onEmit: {
            ClosedCorrection: () => Message.ClosedCorrection(),
            Moving: (moving) => Message.Moving({ date: dateOf(moving.day) }),
            PressedCorrect: () => Message.Picked({ action: "correct" }),
            PressedPhoto: () => Message.PressedPhoto(),
            PressedPin: ({ itemId }) => Message.PressedPin({ itemId }),
            RanOut: () => Message.Pinned(),
            TookTip: () => Message.Pinned(),
          },
          props: {
            at,
            correcting,
            day,
            failed: model.failed,
            // Today's meal has no call to repeat it: a second helping is rare,
            // and lives in the menu.
            foot: !isToday,
            journal: true,
            meal,
            pinned: Arr.flatMap(
              favorites.favorites,
              ({ kind, sourceItemId }) =>
                kind === "food" && sourceItemId !== null ? [sourceItemId] : []
            ),
            recent: [...state.meals, ...mealsOf(h.queries.habits)],
            reread,
            tip: null,
          },
          slots: {
            above: Hero(h, { meal, width }),
            foot:
              !isToday &&
              Button(h, {
                id: "repeat",
                label: t(language, `logging.meal.repeat.${meal.mealType}`),
                loading: repeating,
                onPress: Message.PressedRepeat(),
              }),
          },
        }),
        // The correction has its own way out.
        !correcting &&
          h.view
            .style({
              flexDirection: "row",
              justifyContent: "space-between",
              left: space.screen,
              pointerEvents: "box-none",
              position: "absolute",
              right: space.screen,
              top: sheetTop(app),
            })
            .children(
              Corner(h, {
                icon: "close",
                label: t(language, "common.close"),
                onPress: Message.PressedClose(),
                size: 17,
              }),
              Corner(h, {
                busy,
                icon: "more",
                label: t(language, "logging.meal.more"),
                onPress: Message.PressedMenu(),
                size: 18,
              })
            ),
        menu && Menu(h, actionsOf({ at, favorites, language, meal, person }))
      );

    return KeyboardAvoidingView(h, {
      props: {
        // On iOS the meal scrolls clear of the keyboard, and only the button of
        // a correction has to be lifted over it.
        enabled: correcting || app.os === "android",
        offset: keyboardOffset(app),
      },
      view: ({ root }) => root(page),
    });
  },
});

export const MealPage = Page.pipe(Component.provide([Meals.layer, UnpinLive]));
