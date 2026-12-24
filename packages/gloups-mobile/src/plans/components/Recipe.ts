import type { CookingSession } from "@gloups/domain/Kitchen/CookingSession";
import * as Arr from "effect/Array";

import { formatGrams, formatKcal } from "#format/format";
import { applianceLabel } from "#format/kitchen";
import { MACROS } from "#format/macros";
import { t } from "#i18n/index";
import { DishArt } from "#kit/DishArt";
import { Icon } from "#kit/Icon";
import { Tap, type TapOptions } from "#kit/Tap";
import { Eyebrow, Text } from "#kit/Text";
import { type Look, theme } from "#kit/theme";

import { momentOf, type Recipe as Dish } from "../batch.ts";
import { Hairline } from "./parts.ts";

const PICTURE = 48;
/** Where the words of a row start, past its picture. */
const INSET = 76;

/** What a dish needs, how it is made, and how it comes back on the day. */
const Details = <Msg>(
  h: Look<Msg>,
  {
    index,
    onSwap,
    session,
    ...dish
  }: Dish & {
    readonly index: number;
    readonly session: Pick<CookingSession, "shopping" | "steps">;
    readonly onSwap: TapOptions<Msg>["onPress"];
  }
) => {
  const { language, scheme } = h.reads.app;
  const { color, radius, space } = theme(scheme);
  const { appliances, finish, freezes, reheat, title } = dish;
  const shopping = Arr.filter(session.shopping, ({ recipes }) =>
    Arr.contains(recipes, index)
  );
  const steps = Arr.filter(session.steps, ({ recipe }) => recipe === index);

  const group = (label: string) =>
    h.view.style({ gap: space.xxs }).children(Eyebrow(h).children(label));

  const macros = h.view
    .style({
      backgroundColor: color.surface,
      borderRadius: radius.tile,
      flexDirection: "row",
      paddingVertical: space.sm,
    })
    .children(
      Arr.map(MACROS, ({ key, label, short }) =>
        h.view
          .key(key)
          .props({
            accessibilityLabel: t(language, "planning.macroA11y", {
              grams: Math.round(dish[`${key}G`]),
              macro: label(language),
            }),
            accessible: true,
          })
          .style({ alignItems: "center", flex: 1 })
          .children(
            Text(h, "figure", `${key}Text`)
              .props({
                adjustsFontSizeToFit: true,
                minimumFontScale: 0.6,
                numberOfLines: 1,
              })
              .style({ fontSize: 15, lineHeight: 20 })
              .children(formatGrams(dish[`${key}G`])),
            Text(h, "caption", "inkSecondary")
              .prop("maxFontSizeMultiplier", 1.3)
              .style({ fontSize: 12 })
              .children(short(language))
          )
      )
    );

  return h.view
    .style({
      gap: space.md,
      paddingBottom: space.lg,
      paddingLeft: INSET,
      paddingRight: space.lg,
    })
    .children(
      macros,
      Text(h, "caption", "inkSecondary").children(
        Arr.join(
          [
            ...Arr.map(appliances, (one) => applianceLabel(one, language)),
            freezes
              ? t(language, "planning.batch.recipe.freezes")
              : t(language, "planning.batch.recipe.fridgeOnly"),
          ],
          " · "
        )
      ),
      group(t(language, "planning.batch.recipe.ingredients")).children(
        // The model writes the names, and may write one twice.
        Arr.map(shopping, ({ name, quantity, recipes }, at) => {
          const line = quantity === null ? name : `${name}, ${quantity}`;

          return Text(h, "body")
            .key(`${at}-${name}`)
            .children(
              recipes.length > 1
                ? `${line} (${t(language, "planning.batch.recipe.severalDishes")})`
                : line
            );
        })
      ),
      steps.length > 0 &&
        group(t(language, "planning.batch.recipe.steps")).children(
          Arr.map(steps, ({ text }, at) =>
            Text(h, "body")
              .key(String(at))
              .children(`${at + 1}. ${text}`)
          )
        ),
      group(t(language, "planning.batch.recipe.onTheDay")).children(
        Text(h, "body").children(
          finish === null ? reheat : `${reheat}. ${finish}`
        )
      ),
      Tap(h, { id: `swap ${index}`, onPress: onSwap })
        .prop(
          "accessibilityLabel",
          t(language, "planning.batch.recipe.swapA11y", { title })
        )
        .style({
          alignSelf: "flex-start",
          justifyContent: "center",
          minHeight: 44,
        })
        .children(
          Text(h, "body", "accentText").children(
            t(language, "planning.batch.recipe.swap")
          )
        )
    );
};

/** A dish of a session, which opens on its details once the session is whole. */
export const Recipe = <Msg>(
  h: Look<Msg>,
  {
    dish,
    index,
    people = 1,
    whole,
  }: {
    readonly dish: Dish;
    readonly index: number;
    /** Everyone at the table: each of them gets a box of every portion. */
    readonly people?: number | undefined;
    readonly whole?:
      | {
          readonly session: Pick<CookingSession, "shopping" | "steps">;
          readonly isOpen: boolean;
          readonly onToggle: Msg;
          /** One dish out, the others kept. */
          readonly onSwap: Msg;
        }
      | undefined;
  }
) => {
  const { language, scheme } = h.reads.app;
  const { color, space } = theme(scheme);
  const { portions, title, totalKcal, why } = dish;
  const isOpen = whole?.isOpen === true;

  const about = [
    ...(dish.mealType === null
      ? []
      : [t(language, `planning.batch.moment.${dish.mealType}`)]),
    t(language, "planning.batch.recipe.boxes", { count: portions * people }),
    t(language, "planning.batch.recipe.kcalPerBox", {
      kcal: formatKcal(totalKcal, language),
    }),
  ];

  const row = Tap(h, {
    dim: false,
    disabled: whole === undefined,
    id: `dish ${index}`,
    onPress: () => whole?.onToggle,
    state: whole === undefined ? {} : { expanded: isOpen },
  })
    .prop(
      "accessibilityLabel",
      whole === undefined
        ? title
        : t(
            language,
            isOpen
              ? "planning.batch.recipe.hideA11y"
              : "planning.batch.recipe.showA11y",
            { title }
          )
    )
    .style({
      alignItems: "center",
      flexDirection: "row",
      gap: space.md,
      paddingHorizontal: space.lg,
      paddingVertical: 10,
    })
    .children(
      DishArt(h, {
        mealType: momentOf(dish),
        radius: 12,
        size: PICTURE,
        title,
      }),
      h.view.style({ flex: 1 }).children(
        Text(h, "label").children(title),
        Text(h, "caption", "inkSecondary").children(Arr.join(about, " · ")),
        why !== "" &&
          Text(h, "caption", "inkSecondary")
            .prop("numberOfLines", isOpen ? 0 : 2)
            .children(why)
      ),
      whole !== undefined &&
        h.view
          .style({ transform: [{ rotate: isOpen ? "90deg" : "0deg" }] })
          .children(
            Icon({
              color: color.inkTertiary,
              name: "chevron",
              size: 13,
              weight: "bold",
            })
          )
    );

  return h.view.key(`${index}-${title}`).children(
    index > 0 && Hairline(h, INSET),
    row,
    whole !== undefined &&
      isOpen &&
      Details(h, {
        ...dish,
        index,
        onSwap: whole.onSwap,
        session: whole.session,
      })
  );
};
