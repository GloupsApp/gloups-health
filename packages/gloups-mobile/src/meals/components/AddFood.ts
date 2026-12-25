import { ActivityIndicator } from "@effect/ui-native/kit/ActivityIndicator";
import { KeyboardAvoidingView } from "@effect/ui-native/kit/KeyboardAvoidingView";
import { Modal } from "@effect/ui-native/kit/Modal";
import * as Native from "@effect/ui-native/Native";
import { shownFavorites } from "@gloups/client/overlay";
import { SavedFavorites, SavedHabits } from "@gloups/client/saved";
import { entriesOf, Waiting } from "@gloups/client/waiting";
import { byUse } from "@gloups/domain/Kitchen/Favorites.state";
import {
  type FoodSuggestion,
  foodSuggestions,
} from "@gloups/domain/rules/favorite";
import { MAX_FIGURE, Serving } from "@gloups/domain/rules/meal";
import {
  formatPortion,
  PICKABLE_UNITS,
  unitName,
} from "@gloups/domain/rules/units";
import * as Arr from "effect/Array";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import { formatCalories } from "#format/format";
import { readDecimal } from "#i18n/format";
import { t } from "#i18n/index";
import { beside } from "#kit/beside";
import { Button } from "#kit/Button";
import { Group } from "#kit/Group";
import { Icon } from "#kit/Icon";
import { keyboardOffset } from "#kit/keyboard";
import { makeRoom } from "#kit/motion";
import { Scroll } from "#kit/Scroll";
import { SearchField } from "#kit/SearchField";
import { Sheet } from "#kit/Sheet";
import { Tap } from "#kit/Tap";
import { Eyebrow, Text } from "#kit/Text";
import { type Look, theme, type Tone } from "#kit/theme";
import { SignedIn } from "#session/components/SignedIn";

import { mealsOf, sheetOf } from "../saved.ts";

/** What is typed of a food, as it is typed. */
const Form = Schema.Struct({
  name: Schema.String,
  quantity: Schema.String,
  kcal: Schema.String,
  proteinG: Schema.String,
  carbG: Schema.String,
  fatG: Schema.String,
  fiberG: Schema.String,
});
type Form = typeof Form.Type;
const Field = Schema.Literals([
  "name",
  "quantity",
  "kcal",
  "proteinG",
  "carbG",
  "fatG",
  "fiberG",
]);
type Field = typeof Field.Type;

const EMPTY: Form = {
  carbG: "",
  fatG: "",
  fiberG: "",
  kcal: "",
  name: "",
  proteinG: "",
  quantity: "100",
};

const Message = UiSchema.TaggedEnum({
  Searched: { query: Schema.String },
  PressedFood: { food: Serving },
  PressedAsk: {},
  PressedType: {},
  PressedAdd: {},
  PressedClose: {},
  PickedUnit: { unit: Schema.String },
  Typed: { field: Field, text: Schema.String },
});
type Message = typeof Message.Type;

const AddFoodEvents = UiSchema.TaggedEnum({
  Closed: {},
  Picked: { food: Serving },
  /** For the model to read, which costs an analysis. */
  Described: { text: Schema.String },
});

const isFigure = (text: string): boolean =>
  text !== "" && Number.isFinite(readDecimal(text)) && readDecimal(text) >= 0;

/** Of a macro nobody typed, nothing. */
const grams = (text: string): number =>
  isFigure(text) ? readDecimal(text) : 0;

/** The longest name the journal takes, and the longest figure that makes sense. */
const NAME = 200;
const FIGURE = 7;

/** The most the journal takes of one food. */
const MOST = 10_000;

/** The food typed in, or null while it says too little, or more than the journal takes. */
const foodOf = (
  { carbG, fatG, fiberG, kcal, name, proteinG, quantity }: Form,
  unit: string
): Serving | null => {
  const called = Str.trim(name);
  const much = readDecimal(quantity);

  return called.length > 1 &&
    much > 0 &&
    much <= MOST &&
    isFigure(kcal) &&
    Arr.every(
      [kcal, carbG, fatG, fiberG, proteinG],
      (text) => grams(text) <= MAX_FIGURE
    )
    ? {
        hidden: false,
        name: called,
        portion: {
          alcoholG: 0,
          carbG: grams(carbG),
          fatG: grams(fatG),
          fiberG: grams(fiberG),
          grams: unit === "g" || unit === "ml" ? much : null,
          kcal: Math.round(readDecimal(kcal)),
          proteinG: grams(proteinG),
          quantity: much,
          unit,
        },
      }
    : null;
};

const FoodRow = (
  h: Look<Message>,
  { food, last }: { readonly food: FoodSuggestion; readonly last: boolean }
) => {
  const { hairline, language, scheme } = h.reads.app;
  const { color, space } = theme(scheme);
  const { fill, row } = beside(h);
  const { favoriteId, hidden, name, portion } = food;
  const said = formatPortion(
    portion.quantity,
    portion.unit,
    portion.grams,
    language
  );

  return Tap(h, {
    dim: false,
    id: `food:${favoriteId ?? "recent"}:${name}`,
    onPress: Message.PressedFood({ food: { hidden, name, portion } }),
  })
    .key(`${favoriteId ?? "recent"}:${name}`)
    .prop(
      "accessibilityLabel",
      t(language, "logging.addFoodSheet.addLabel", { name })
    )
    .style({
      alignItems: "center",
      flexDirection: "row",
      gap: 10,
      paddingLeft: space.lg,
    })
    .children(
      favoriteId !== null &&
        Icon({
          color: color.accent,
          name: "star",
          size: 14,
          solid: true,
          weight: "light",
        }),
      h.view
        .style({
          alignItems: "center",
          borderBottomColor: color.line,
          borderBottomWidth: last ? 0 : hairline,
          columnGap: space.md,
          flex: 1,
          minHeight: 48,
          paddingRight: space.lg,
          paddingVertical: space.sm,
          ...row,
        })
        .children(
          Text(h, "body").prop("numberOfLines", 2).style(fill).children(name),
          Text(h, "caption", "inkSecondary").children(
            `${said} · ${formatCalories(portion.kcal, language)}`
          )
        )
    );
};

/** Two sections rather than twenty rows: a starred food lost among the recent ones reads as a star that did nothing. */
const Section = (
  h: Look<Message>,
  {
    foods,
    title,
  }: { readonly foods: readonly FoodSuggestion[]; readonly title: string }
) => {
  const { space } = theme(h.reads.app.scheme);

  return h.view
    .key(title)
    .style({ gap: 6 })
    .children(
      Eyebrow(h).style({ paddingHorizontal: space.lg }).children(title),
      Group(h).children(
        Arr.map(foods, (food, index) =>
          FoodRow(h, { food, last: index === foods.length - 1 })
        )
      )
    );
};

/** Asks the model about what was searched for: the fallback, since it costs. */
const Ask = (h: Look<Message>, query: string) => {
  const { language, scheme } = h.reads.app;
  const { color, radius, space } = theme(scheme);

  return Tap(h, { id: "ask", onPress: Message.PressedAsk() })
    .style({
      alignItems: "center",
      backgroundColor: color.card,
      borderCurve: "continuous",
      borderRadius: radius.card,
      flexDirection: "row",
      gap: space.md,
      minHeight: 56,
      paddingHorizontal: space.lg,
      paddingVertical: 10,
    })
    .children(
      Icon({ color: color.accent, name: "sparkles", size: 18 }),
      h.view
        .style({ flex: 1, gap: 1 })
        .children(
          Text(h, "body", "accentText").children(
            t(language, "logging.addFoodSheet.ask", { query })
          ),
          Text(h, "caption", "inkSecondary").children(
            t(language, "logging.addFoodSheet.askCost")
          )
        ),
      Icon({
        color: color.inkTertiary,
        name: "chevron",
        size: 13,
        weight: "bold",
      })
    );
};

/** A row as in the system's settings: the label left, the value typed right. */
const Row = (
  h: Look<Message>,
  {
    field,
    form,
    keyboard,
    label,
    placeholder,
    suffix,
  }: {
    readonly field: Field;
    readonly form: Form;
    readonly label: string;
    readonly placeholder?: string;
    readonly keyboard?: "decimal-pad" | "number-pad";
    /** The unit of the value. */
    readonly suffix?: string;
  }
) => {
  const { hairline, largeText, scheme } = h.reads.app;
  const { color, font, space } = theme(scheme);
  const { row } = beside(h);

  return h.view
    .key(field)
    .style({
      alignItems: "center",
      borderBottomColor: color.line,
      borderBottomWidth: hairline,
      flexDirection: "row",
      gap: space.md,
      paddingRight: space.lg,
      // The words of the food need the whole width in large text.
      ...(field === "name" && row),
    })
    .children(
      Text(h, "body", "inkSecondary").children(label),
      h.input
        .value(form[field])
        .placeholder(placeholder)
        .props({
          accessibilityLabel: label,
          keyboardType: keyboard,
          maxLength: keyboard === undefined ? NAME : FIGURE,
          placeholderTextColor: color.inkTertiary,
        })
        .style({
          ...font.body,
          color: color.ink,
          fontSize: 17,
          minHeight: 46,
          ...(field === "name" && largeText
            ? { textAlign: "left" as const }
            : { flex: 1, textAlign: "right" as const }),
        })
        .on("input", ({ value }) => Message.Typed({ field, text: value })),
      suffix !== undefined && Text(h, "body", "inkSecondary").children(suffix)
    );
};

const MACROS = [
  { field: "proteinG", name: "protein", tone: "proteinText" },
  { field: "carbG", name: "carbs", tone: "carbText" },
  { field: "fatG", name: "fat", tone: "fatText" },
  { field: "fiberG", name: "fiber", tone: "fiberText" },
] as const satisfies readonly { field: Field; name: string; tone: Tone }[];

/** Four to a row on the smallest phone, the figure over its name. */
const MacroFields = (h: Look<Message>, form: Form) => {
  const { language, scheme } = h.reads.app;
  const { color, font, space } = theme(scheme);

  return h.view
    .style({
      flexDirection: "row",
      gap: space.sm,
      paddingRight: space.lg,
      paddingVertical: 10,
    })
    .children(
      Arr.map(MACROS, ({ field, name, tone }) => {
        const label = t(language, `logging.addFoodSheet.fields.${name}`);

        return h.view
          .key(field)
          .style({ alignItems: "center", flex: 1, gap: 4 })
          .children(
            h.input
              .value(form[field])
              .placeholder("g")
              .props({
                accessibilityLabel: t(
                  language,
                  "logging.addFoodSheet.inGrams",
                  {
                    label,
                  }
                ),
                keyboardType: "decimal-pad",
                maxLength: FIGURE,
                placeholderTextColor: color.inkTertiary,
              })
              .style({
                ...font.rounded,
                alignSelf: "stretch",
                backgroundColor: color.surface,
                borderRadius: 9,
                color: color[tone],
                fontSize: 17,
                minHeight: 36,
                textAlign: "center",
              })
              .on("input", ({ value }) =>
                Message.Typed({ field, text: value })
              ),
            Text(h, "caption", "inkSecondary")
              .props({ adjustsFontSizeToFit: true, numberOfLines: 1 })
              .children(`${label} (g)`)
          );
      })
    );
};

const Units = (h: Look<Message>, unit: string) => {
  const { hairline, language, scheme } = h.reads.app;
  const { color, space } = theme(scheme);

  return h.scroll
    .horizontal()
    .props({
      keyboardShouldPersistTaps: "handled",
      showsHorizontalScrollIndicator: false,
    })
    .style({
      borderBottomColor: color.line,
      borderBottomWidth: hairline,
    })
    .contentContainerStyle({
      paddingRight: space.lg,
      paddingVertical: space.sm,
    })
    .children(
      h.view
        .style({
          backgroundColor: color.surface,
          borderRadius: 9,
          flexDirection: "row",
          padding: 2,
        })
        .children(
          Arr.map(PICKABLE_UNITS, (option) => {
            const isChosen = option === unit;
            const says = unitName(option, language);

            return Tap(h, {
              hitSlop: { bottom: 6, top: 6 },
              id: `unit:${option}`,
              onPress: Message.PickedUnit({ unit: option }),
              state: { checked: isChosen, selected: isChosen },
            })
              .key(option)
              .props({
                accessibilityLabel: t(
                  language,
                  "logging.addFoodSheet.unitLabel",
                  { unit: says }
                ),
                role: "radio",
              })
              .style({
                backgroundColor: isChosen ? color.card : "transparent",
                borderRadius: 7,
                justifyContent: "center",
                minHeight: 32,
                paddingHorizontal: 11,
              })
              .children(Text(h, "meta").children(says));
          })
        )
    );
};

/** What still works when the day's analyses are spent. */
const TypedIn = (
  h: Look<Message>,
  { form, unit }: { readonly form: Form; readonly unit: string }
) => {
  const { language, scheme } = h.reads.app;
  const { space } = theme(scheme);
  const label = (field: "calories" | "food" | "quantity") =>
    t(language, `logging.addFoodSheet.fields.${field}`);

  return h.view.style({ gap: space.lg }).children(
    Group(h)
      .style({ paddingLeft: space.lg })
      .children(
        Row(h, {
          field: "name",
          form,
          label: label("food"),
          placeholder: t(
            language,
            "logging.addFoodSheet.fields.foodPlaceholder"
          ),
        }),
        Row(h, {
          field: "quantity",
          form,
          keyboard: "decimal-pad",
          label: label("quantity"),
          suffix: unitName(unit, language),
        }),
        Units(h, unit),
        Row(h, {
          field: "kcal",
          form,
          keyboard: "number-pad",
          label: label("calories"),
          placeholder: "0",
          suffix: "cal",
        }),
        MacroFields(h, form)
      ),
    Button(h, {
      disabled: foodOf(form, unit) === null,
      id: "add",
      label: t(language, "logging.addFoodSheet.add"),
      onPress: Message.PressedAdd(),
    })
  );
};

/**
 * Adds one food to a meal, over the page while it is drawn. What this person
 * already eats comes first and costs nothing; describing it to the model is
 * the fallback, and typing the values is what still works without one. Whoever
 * draws it takes it away on any of its events.
 */
export const AddFood = Native.component({
  name: "AddFood",
  props: Schema.Struct({
    /** Offers to ask the model. */
    asks: Schema.Boolean,
    /** A name to start the typed form with, open. */
    prefill: Schema.optional(Schema.String),
  }),
  model: Schema.Struct({
    form: Form,
    query: Schema.String,
    typing: Schema.Boolean,
    unit: Schema.String,
  }),
  message: Message,
  events: AddFoodEvents,
  reads: { app: Ambient, person: SignedIn },
  queries: {
    favorites: {
      query: SavedFavorites,
      args: ({ reads }) => ({ person: reads.person }),
    },
    habits: {
      query: SavedHabits,
      args: ({ reads }) => ({ person: reads.person }),
    },
    outbox: { query: Waiting, args: () => ({}) },
  },
}).make({
  init: ($) => {
    const { prefill = "" } = $.props;

    return {
      form: { ...EMPTY, name: Str.slice(prefill, 0, NAME) },
      query: "",
      typing: prefill !== "",
      unit: "g",
    };
  },
  update: {
    PickedUnit: ($, { unit }) => $.evolve({ unit }),
    PressedAdd: ($) => {
      const food = foodOf($.model.form, $.model.unit);

      return food === null ? $.model : $.emit(AddFoodEvents.Picked({ food }));
    },
    PressedAsk: ($) => $.emit(AddFoodEvents.Described({ text: $.model.query })),
    PressedClose: ($) => $.emit(AddFoodEvents.Closed()),
    PressedFood: ($, { food }) => $.emit(AddFoodEvents.Picked({ food })),
    PressedType: ($) =>
      $.evolve({ typing: (typing) => !typing }).viewTransition(
        makeRoom($.reads.app)
      ),
    Searched: ($, { query }) => $.evolve({ query }),
    Typed: ($, { field, text }) =>
      $.evolve({ form: (form) => ({ ...form, [field]: text }) }),
  },
  view: (h, { form, query, typing, unit }) => {
    const { app, person } = h.reads;
    const { language, scheme } = app;
    const { color, space } = theme(scheme);
    const { favorites, habits, outbox } = h.queries;

    const { favorites: pinned } = shownFavorites({
      entries: entriesOf(outbox),
      person,
      sheet: sheetOf(favorites),
    });
    const foods = foodSuggestions({
      pinned: byUse(pinned),
      query,
      recent: Arr.flatMap(mealsOf(habits), ({ items }) => items),
    });
    const starred = Arr.filter(foods, ({ favoriteId }) => favoriteId !== null);
    const recent = Arr.filter(foods, ({ favoriteId }) => favoriteId === null);
    const isKnown = habits.pipe(AsyncResult.value, Option.isSome);

    const typeValues = Tap(h, {
      id: "type",
      onPress: Message.PressedType(),
      state: { expanded: typing },
    })
      .style({
        alignItems: "center",
        flexDirection: "row",
        gap: space.sm,
        minHeight: 44,
        paddingHorizontal: space.lg,
      })
      .children(
        Text(h, "eyebrow", "inkSecondary")
          .style({ flex: 1 })
          .children(t(language, "logging.addFoodSheet.typeValues")),
        h.view
          .style({ transform: [{ rotate: typing ? "180deg" : "0deg" }] })
          .children(
            Icon({
              color: color.inkSecondary,
              name: "chevronDown",
              size: 14,
              weight: "bold",
            })
          )
      );

    const typed = h.view
      .key("typed")
      .style({ gap: 6 })
      .children(typeValues, typing && TypedIn(h, { form, unit }));
    // Words brought here are first, or they look lost under what is usual.
    const isBrought = h.props.prefill !== undefined;

    const body = Scroll(h, { sheet: true })
      .contentContainerStyle({ gap: space.lg, paddingTop: space.sm })
      .children(
        SearchField(h, {
          onEmit: {
            Searched: (searched) => Message.Searched({ query: searched.query }),
          },
          props: {
            autoFocus: !typing,
            delayMs: 180,
            placeholder: t(language, "logging.addFoodSheet.searchPlaceholder"),
          },
        }),
        isBrought && typed,
        !isKnown &&
          Arr.isReadonlyArrayEmpty(foods) &&
          ActivityIndicator(h, { props: { color: color.accent } }),
        Arr.isReadonlyArrayNonEmpty(starred) &&
          Section(h, {
            foods: starred,
            title: t(language, "logging.addFoodSheet.sections.favorites"),
          }),
        Arr.isReadonlyArrayNonEmpty(recent) &&
          Section(h, {
            foods: recent,
            title: t(language, "logging.addFoodSheet.sections.usual"),
          }),
        h.props.asks && query.length > 1 && Ask(h, query),
        !isBrought && typed
      );

    return Modal(h, {
      allowSwipeDismissal: true,
      animationType: "slide",
      onRequestClose: Message.PressedClose(),
      presentationStyle: "pageSheet",
    }).children(
      KeyboardAvoidingView(h, {
        props: { offset: keyboardOffset(h.reads.app) },
        view: ({ root }) =>
          root(
            Sheet(h, {
              children: body,
              onClose: Message.PressedClose(),
              title: t(language, "logging.addFoodSheet.title"),
            })
          ),
      })
    );
  },
});
