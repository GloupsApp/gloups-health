import { Switch } from "@effect/ui-native/kit/Switch";
import * as Native from "@effect/ui-native/Native";
import { shownShopping } from "@gloups/client/overlay";
import { SavedMe, SavedShopping } from "@gloups/client/saved";
import { entriesOf, Keep, Waiting } from "@gloups/client/waiting";
import { ChangePantry } from "@gloups/domain/Kitchen/ChangePantry.command";
import type { PersonId } from "@gloups/domain/Person.id";
import {
  Allergy,
  Appliance,
  changedKitchen,
  DEFAULT_KITCHEN,
  Kitchen,
  KitchenChange,
} from "@gloups/domain/rules/kitchen";
import * as Arr from "effect/Array";
import * as Num from "effect/Number";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Schema from "effect/Schema";
import * as Struct from "effect/Struct";
import * as Command from "effect/ui/Command";
import * as Component from "effect/ui/Component";
import type * as Query from "effect/ui/Query";
import * as Router from "effect/ui/Router";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import {
  ALLERGIES,
  type ApplianceChoice,
  APPLIANCES,
  COOKING_LEVELS,
  DIETS,
} from "#format/kitchen";
import { t } from "#i18n/index";
import { AboveKeyboard } from "#kit/AboveKeyboard";
import { Chip } from "#kit/Chip";
import { Group } from "#kit/Group";
import { Icon } from "#kit/Icon";
import { Intro } from "#kit/Intro";
import { Scroll } from "#kit/Scroll";
import { Sheet } from "#kit/Sheet";
import { Tap } from "#kit/Tap";
import { Eyebrow, Text } from "#kit/Text";
import { type Look, theme } from "#kit/theme";
import * as Svg from "#native/Svg";
import { Dislikes } from "#profile/components/Dislikes";
import { ChangeKitchen } from "#profile/kitchen";
import { SignedIn } from "#session/components/SignedIn";
import { AskAgain } from "#session/refresh";

import { Opening } from "../Opening.ts";
import { Unavailable } from "../Unavailable.ts";

const MOST_AT_TABLE = 8;

const Message = UiSchema.TaggedEnum({
  PressedClose: {},
  PressedRetry: {},
  /** A choice among a few, or the words of a field. */
  Changed: {
    change: Schema.Struct(
      Struct.map(
        Struct.pick(Kitchen.fields, [
          "cookingLevel",
          "diet",
          "dislikes",
          "household",
          "novelty",
        ]),
        Schema.optionalKey
      )
    ),
  },
  ToggledAppliance: { appliance: Appliance },
  ToggledAllergy: { allergy: Allergy },
  LeftPantry: { item: Schema.String },
  Saved: { id: Schema.Int, version: Schema.Int },
  NotSaved: { id: Schema.Int },
});
type Message = typeof Message.Type;

const NOVELTY = [
  { key: "classics", novelty: false },
  { key: "new", novelty: true },
] as const;

/** With it when it was not there, and without it when it was. */
const toggled = <A>(all: readonly A[], one: A) =>
  Arr.contains(all, one)
    ? { add: [], remove: [one] }
    : { add: [one], remove: [] };

const Section = <R>(
  h: Look<Message>,
  {
    children,
    footer,
    title,
  }: {
    readonly title: string;
    readonly footer?: string | undefined;
    readonly children: Native.NoTextInput<Message, R>;
  }
) => {
  const { space } = theme(h.reads.app.scheme);

  return h.view
    .key(title)
    .style({ gap: 6 })
    .children(
      Eyebrow(h).style({ paddingHorizontal: space.lg }).children(title),
      children,
      footer !== undefined &&
        Text(h, "caption", "inkSecondary")
          .style({ paddingHorizontal: space.lg })
          .children(footer)
    );
};

/** What a row holds past its leading edge, where the line above it starts. */
const Line = (h: Look<Message>, index: number) => {
  const { hairline, scheme } = h.reads.app;
  const { color, space } = theme(scheme);

  return h.view.style({
    alignItems: "center",
    borderTopColor: color.line,
    borderTopWidth: index === 0 ? 0 : hairline,
    flex: 1,
    flexDirection: "row",
    gap: space.md,
    marginLeft: space.md,
    minHeight: 52,
    paddingRight: space.lg,
    paddingVertical: space.sm,
  });
};

const CheckRow = (
  h: Look<Message>,
  {
    detail,
    id,
    index,
    isOn,
    label,
    onPress,
  }: {
    readonly id: string;
    readonly index: number;
    readonly label: string;
    readonly detail: string;
    readonly isOn: boolean;
    readonly onPress: Message;
  }
) => {
  const { color, space } = theme(h.reads.app.scheme);

  return Tap(h, { id, onPress, state: { checked: isOn, selected: isOn } })
    .key(id)
    .prop("role", "radio")
    .style({ flexDirection: "row", paddingLeft: space.xs })
    .children(
      Line(h, index).children(
        h.view
          .style({ flex: 1 })
          .children(
            Text(h, "body").children(label),
            Text(h, "caption", "inkSecondary").children(detail)
          ),
        h.view.style({ alignItems: "flex-end", width: 20 }).children(
          isOn &&
            Icon({
              color: color.accent,
              name: "check",
              size: 17,
              weight: "bold",
            })
        )
      )
    );
};

const ApplianceRow = (
  h: Look<Message>,
  {
    appliance,
    index,
    isOn,
  }: {
    readonly appliance: ApplianceChoice;
    readonly index: number;
    readonly isOn: boolean;
  }
) => {
  const { language, scheme } = h.reads.app;
  const { color, space } = theme(scheme);
  const label = appliance.label(language);
  const detail = appliance.detail(language);

  return h.view
    .key(appliance.key)
    .style({
      alignItems: "center",
      flexDirection: "row",
      paddingLeft: space.lg,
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
          Svg.Svg({ height: 19, viewBox: [0, 0, 24, 24], width: 19 })
            .props({
              accessibilityElementsHidden: true,
              importantForAccessibility: "no-hide-descendants",
            })
            .children(
              Svg.Path.props({
                d: appliance.path,
                fill: "none",
                stroke: color.inkOnSurface,
                strokeLinecap: "round",
                strokeLinejoin: "round",
                strokeWidth: 1.8,
              })
            )
        ),
      Line(h, index).children(
        h.view
          .style({ flex: 1 })
          .children(
            Text(h, "body").children(label),
            detail !== "" && Text(h, "caption", "inkSecondary").children(detail)
          ),
        Switch(h, {
          onToggle: () =>
            Message.ToggledAppliance({ appliance: appliance.key }),
          props: {
            checked: isOn,
            trackColor: { false: color.line, true: color.primaryFill },
          },
        })
          .prop("accessibilityLabel", label)
          // The kit puts it at the top of its row.
          .style({ alignSelf: "center" })
      )
    );
};

/** How many eat, one more or one less at a time. */
const Household = (h: Look<Message>, household: number) => {
  const { hairline, language, scheme } = h.reads.app;
  const { color, radius, space } = theme(scheme);

  return Group(h)
    .style({
      alignItems: "center",
      flexDirection: "row",
      minHeight: 52,
      paddingLeft: space.lg,
      paddingRight: space.sm,
    })
    .children(
      Text(h, "body")
        .prop("accessibilityLiveRegion", "polite")
        .style({ flex: 1 })
        .children(
          t(
            language,
            household > 1
              ? "account.kitchen.householdOther"
              : "account.kitchen.householdOne",
            { count: household }
          )
        ),
      h.view
        .style({
          alignItems: "center",
          backgroundColor: color.surface,
          borderRadius: radius.pill,
          flexDirection: "row",
        })
        .children(
          Arr.map([-1, 1], (by) => {
            const next = household + by;

            return Tap(h, {
              disabled: !Num.between(next, {
                maximum: MOST_AT_TABLE,
                minimum: 1,
              }),
              hitSlop: 4,
              id: `household:${by}`,
              onPress: Message.Changed({ change: { household: next } }),
            })
              .key(String(by))
              .prop(
                "accessibilityLabel",
                t(
                  language,
                  by < 0 ? "account.kitchen.fewer" : "account.kitchen.more"
                )
              )
              .style({
                alignItems: "center",
                borderLeftColor: color.line,
                borderLeftWidth: by > 0 ? hairline : 0,
                height: 36,
                justifyContent: "center",
                width: 48,
              })
              .children(
                Icon({
                  color: color.ink,
                  name: by < 0 ? "minus" : "plus",
                  size: 17,
                  weight: "bold",
                })
              );
          })
        )
    );
};

const Chips = (h: Look<Message>) =>
  h.view.style({
    flexDirection: "row",
    flexWrap: "wrap",
    gap: theme(h.reads.app.scheme).space.sm,
  });

/** Everything a recipe has to respect. Each choice is saved as it is made. */
const Choices = (
  h: Look<Message>,
  {
    failed,
    kitchen,
    pantry,
  }: {
    readonly kitchen: Kitchen;
    readonly pantry: readonly string[];
    readonly failed: boolean;
  }
) => {
  const { language, scheme } = h.reads.app;
  const { space } = theme(scheme);

  return h.view.style({ gap: space.xl, paddingTop: space.xs }).children(
    Intro(h, {
      title: t(language, "account.kitchen.title"),
      words: t(language, "account.kitchen.intro"),
    }),
    failed &&
      Text(h, "caption", "danger")
        .prop("accessibilityLiveRegion", "polite")
        .style({ paddingHorizontal: space.lg })
        .children(t(language, "account.kitchen.failed")),
    Section(h, {
      children: Household(h, kitchen.household),
      footer: t(language, "account.kitchen.table.footer"),
      title: t(language, "account.kitchen.table.title"),
    }),
    Section(h, {
      children: Group(h)
        .prop("role", "radiogroup")
        .children(
          Arr.map(COOKING_LEVELS, ({ detail, key, label }, index) =>
            CheckRow(h, {
              detail: detail(language),
              id: `level:${key}`,
              index,
              isOn: kitchen.cookingLevel === key,
              label: label(language),
              onPress: Message.Changed({ change: { cookingLevel: key } }),
            })
          )
        ),
      footer: t(language, "account.kitchen.time.footer"),
      title: t(language, "account.kitchen.time.title"),
    }),
    Section(h, {
      children: Group(h)
        .prop("role", "radiogroup")
        .children(
          Arr.map(NOVELTY, ({ key, novelty }, index) =>
            CheckRow(h, {
              detail: t(language, `account.kitchen.novelty.${key}.detail`),
              id: `novelty:${key}`,
              index,
              isOn: kitchen.novelty === novelty,
              label: t(language, `account.kitchen.novelty.${key}.label`),
              onPress: Message.Changed({ change: { novelty } }),
            })
          )
        ),
      title: t(language, "account.kitchen.dishes"),
    }),
    Section(h, {
      children: Chips(h)
        .prop("role", "radiogroup")
        .children(
          Arr.map(DIETS, ({ key, label }) =>
            Chip(h, {
              id: `diet:${key}`,
              label: label(language),
              on: kitchen.diet === key,
              onPress: Message.Changed({ change: { diet: key } }),
            }).key(key)
          )
        ),
      title: t(language, "account.kitchen.diet"),
    }),
    Section(h, {
      children: Chips(h).children(
        Arr.map(ALLERGIES, ({ key, label }) =>
          Chip(h, {
            id: `allergy:${key}`,
            label: label(language),
            multiple: true,
            on: Arr.contains(kitchen.allergies, key),
            onPress: Message.ToggledAllergy({ allergy: key }),
          }).key(key)
        )
      ),
      footer: t(language, "account.kitchen.allergies.footer"),
      title: t(language, "account.kitchen.allergies.title"),
    }),
    Section(h, {
      children: Dislikes(h, {
        onEmit: {
          Changed: ({ dislikes }) => Message.Changed({ change: { dislikes } }),
        },
        props: { saved: kitchen.dislikes },
      }),
      title: t(language, "account.kitchen.dislikes"),
    }),
    Arr.isReadonlyArrayNonEmpty(pantry) &&
      Section(h, {
        children: Chips(h).children(
          Arr.map(pantry, (item) =>
            Chip(h, {
              id: `pantry:${item}`,
              label: item,
              multiple: true,
              on: true,
              onPress: Message.LeftPantry({ item }),
            }).key(item)
          )
        ),
        footer: t(language, "account.kitchen.pantry.footer"),
        title: t(language, "account.kitchen.pantry.title"),
      }),
    Section(h, {
      children: Group(h).children(
        Arr.map(APPLIANCES, (appliance, index) =>
          ApplianceRow(h, {
            appliance,
            index,
            isOn: Arr.contains(kitchen.equipment, appliance.key),
          })
        )
      ),
      footer: t(language, "account.kitchen.appliances.footer"),
      title: t(language, "account.kitchen.appliances.title"),
    })
  );
};

const Model = Schema.Struct({
  /**
   * What was chosen here, over what the server says until it shows it. Each
   * choice alone: what another phone said meanwhile shows through.
   */
  chosen: Schema.Array(
    Schema.Struct({
      change: KitchenChange,
      id: Schema.Int,
      /** From where on the account has it, null while it is on its way. */
      version: Schema.NullOr(Schema.Int),
    })
  ),
  /** The name of the next choice. */
  next: Schema.Int,
  failed: Schema.Boolean,
});

/** The kitchen as it was left here, or null while the phone does not know it. */
const kitchenOf = (
  { chosen }: Pick<typeof Model.Type, "chosen">,
  me: Query.Result<typeof SavedMe>
): Kitchen | null =>
  me.pipe(
    AsyncResult.value,
    Option.map(({ cursor, state }) =>
      Arr.reduce(
        Arr.filter(
          chosen,
          ({ version }) => version === null || version > cursor
        ),
        Option.match(state, {
          onNone: () => DEFAULT_KITCHEN,
          onSome: ({ kitchen }) => kitchen,
        }),
        (kitchen, { change }) => changedKitchen({ change, kitchen })
      )
    ),
    Option.getOrNull
  );

/** What is always at home, what waits for a network included. */
const pantryOf = ({
  person,
  shopping,
  waiting,
}: {
  readonly person: PersonId;
  readonly shopping: Query.Result<typeof SavedShopping>;
  readonly waiting: Query.Result<typeof Waiting>;
}): readonly string[] =>
  shownShopping({
    entries: entriesOf(waiting),
    person,
    sheet: AsyncResult.value(shopping),
  }).pantry;

/** Who eats, what they do not eat, and what the kitchen cooks with. */
export const KitchenPage = Native.component({
  name: "KitchenPage",
  model: Model,
  message: Message,
  queries: {
    me: { query: SavedMe, args: ({ reads }) => ({ person: reads.person }) },
    shopping: {
      query: SavedShopping,
      args: ({ reads }) => ({ person: reads.person }),
    },
    waiting: { query: Waiting, args: () => ({}) },
  },
  reads: { app: Ambient, person: SignedIn },
}).make({
  init: () => ({ chosen: [], failed: false, next: 0 }),
  update: ($, message) => {
    const kitchen = kitchenOf($.model, $.queries.me);
    const choose = (change: KitchenChange) => {
      const id = $.model.next;

      // Nothing can be chosen before the page shows what there is.
      return kitchen === null
        ? $.model
        : $.evolve({
            chosen: Arr.append({ change, id, version: null }),
            failed: false,
            next: id + 1,
          }).run(
            ChangeKitchen.make({ change }).pipe(
              Command.match({
                onFailure: () => Message.NotSaved({ id }),
                onSuccess: (version) => Message.Saved({ id, version }),
              })
            )
          );
    };

    return Message.match(message, {
      Changed: ({ change }) => choose(change),
      LeftPantry: ({ item }) =>
        $.run(
          Keep.make({
            drafts: [
              {
                write: ChangePantry.make({
                  add: [],
                  person: $.reads.person,
                  remove: [item],
                }),
              },
            ],
          }).pipe(
            // What waits shows by itself, and the word stays when it was not kept.
            Command.match({
              onFailure: () => Component.noop,
              onSuccess: () => Component.noop,
            })
          )
        ),
      NotSaved: ({ id }) =>
        $.evolve({
          chosen: Arr.filter((one) => one.id !== id),
          failed: true,
        }),
      PressedClose: () => $.run(Router.Back.make({}).pipe(Command.asNoop)),
      PressedRetry: () => $.run(AskAgain.make()),
      Saved: ({ id, version }) =>
        $.evolve({
          chosen: Arr.map((one) => (one.id === id ? { ...one, version } : one)),
        }),
      ToggledAllergy: ({ allergy }) =>
        choose({ allergies: toggled(kitchen?.allergies ?? [], allergy) }),
      ToggledAppliance: ({ appliance }) =>
        choose({ equipment: toggled(kitchen?.equipment ?? [], appliance) }),
    });
  },
  view: (h, { chosen, failed }) => {
    const { me, shopping, waiting } = h.queries;
    const kitchen = kitchenOf({ chosen }, me);

    if (kitchen === null) {
      return AsyncResult.isFailure(me)
        ? Unavailable(h, {
            onClose: Message.PressedClose(),
            onRetry: Message.PressedRetry(),
          })
        : Opening(h);
    }

    const page = Sheet(h, {
      children: Scroll(h, { sheet: true })
        .prop("automaticallyAdjustKeyboardInsets", true)
        .children(
          Choices(h, {
            failed,
            kitchen,
            pantry: pantryOf({ person: h.reads.person, shopping, waiting }),
          })
        ),
      done: true,
      onClose: Message.PressedClose(),
    });

    return AboveKeyboard(h, page);
  },
});
