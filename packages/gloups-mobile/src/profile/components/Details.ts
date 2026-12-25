import * as Arr from "effect/Array";
import * as Schema from "effect/Schema";

import { formatKcal } from "#format/format";
import { formatKg } from "#format/progress-format";
import { t } from "#i18n/index";
import { beside } from "#kit/beside";
import { Button } from "#kit/Button";
import { Group } from "#kit/Group";
import { Icon } from "#kit/Icon";
import { Segmented } from "#kit/Segmented";
import { Tap } from "#kit/Tap";
import { Text } from "#kit/Text";
import { type Look, theme } from "#kit/theme";

import { Change, Moment, type ProfileDraft } from "../draft.ts";
import { MeasureRow } from "./MeasureRow.ts";

/** The settings that open in place, one at a time. */
export const Panel = Schema.Literals(["body", "activity", "meals"]);
export type Panel = typeof Panel.Type;

interface Options<Msg> {
  readonly draft: ProfileDraft;
  readonly open: Panel | null;
  /** The watch's ordinary day, null until Health holds a week of it. */
  readonly usualMovingKcal: number | null;
  readonly onChange: (change: Change) => Msg;
  readonly onToggle: (panel: Panel) => Msg;
  readonly onLinkHealth: Msg;
}

/** The app's own names: a snack is not one of them. */
const MEALS: Readonly<
  Record<
    Moment,
    | "account.profile.breakfast"
    | "common.mealType.dinner"
    | "common.mealType.lunch"
  >
> = {
  breakfast: "account.profile.breakfast",
  dinner: "common.mealType.dinner",
  lunch: "common.mealType.lunch",
};

/** A row that opens its settings in place, with what they are on its side. */
const Disclosure = <Msg>(
  h: Look<Msg>,
  {
    index,
    isOpen,
    label,
    onPress,
    panel,
    spoken,
    value,
  }: {
    readonly panel: Panel;
    readonly index: number;
    readonly label: string;
    readonly value: string;
    /** What a screen reader says in place of the value. */
    readonly spoken?: string | undefined;
    readonly isOpen: boolean;
    readonly onPress: Msg;
  }
) => {
  const { hairline, largeText, scheme } = h.reads.app;
  const { color, space } = theme(scheme);
  const { row } = beside(h);

  return Tap(h, { id: panel, onPress, state: { expanded: isOpen } })
    .key(panel)
    .prop("accessibilityLabel", `${label}, ${spoken ?? value}`)
    .style({
      alignItems: "center",
      borderTopColor: color.line,
      borderTopWidth: index === 0 ? 0 : hairline,
      flexDirection: "row",
      gap: space.sm,
      marginLeft: space.lg,
      minHeight: 48,
      paddingRight: space.md,
    })
    .children(
      h.view
        .style({
          flex: 1,
          columnGap: space.sm,
          paddingVertical: largeText ? space.sm : 0,
          ...row,
        })
        .children(
          Text(h, "body").children(label),
          // One line whatever the figures: it sits above the fields they come
          // from. In large text it has as many as it needs, under the name.
          Text(h, "body", "inkSecondary")
            .prop("numberOfLines", largeText ? undefined : 1)
            .style(largeText ? {} : { flex: 1, textAlign: "right" })
            .children(value)
        ),
      h.view
        .style({ transform: [{ rotate: isOpen ? "90deg" : "0deg" }] })
        .children(
          Icon({
            color: color.inkSecondary,
            name: "chevron",
            size: 14,
            weight: "bold",
          })
        )
    );
};

const BodyPanel = <Msg>(h: Look<Msg>, { draft, onChange }: Options<Msg>) => {
  const { language, os, scheme } = h.reads.app;
  const { space } = theme(scheme);
  const figure =
    (field: "birthYear" | "heightCm" | "weightKg") => (value: number) =>
      onChange(Change.Figure({ field, value }));
  const inUnit = (label: string, unit: string) =>
    t(language, "account.profile.inUnit", { label, unit });
  const born = t(language, `account.profile.bornIn.${draft.sex}`);
  const height = t(language, "account.measure.height");
  const weight = t(language, "account.measure.weight");

  return h.view
    .key("bodyPanel")
    .style({ paddingBottom: space.xs })
    .children(
      h.view
        .style({
          gap: space.md,
          paddingBottom: space.md,
          paddingHorizontal: space.lg,
        })
        .children(
          Segmented(h, {
            id: "sex",
            onPick: (sex) => onChange(Change.Sex({ sex })),
            options: [
              { label: t(language, "account.sex.male"), value: "male" },
              { label: t(language, "account.sex.female"), value: "female" },
            ],
            value: draft.sex,
          }),
          draft.sex === "female" &&
            h.view.style({ gap: 6 }).children(
              Text(h, "caption", "inkSecondary").children(
                t(language, "account.profile.pregnancy")
              ),
              Segmented(h, {
                id: "expecting",
                onPick: (answer) =>
                  onChange(Change.Expecting({ isExpecting: answer === "yes" })),
                options: [
                  { label: t(language, "account.profile.no"), value: "no" },
                  { label: t(language, "account.profile.yes"), value: "yes" },
                ],
                value: draft.expecting ? "yes" : "no",
              })
            )
        ),
      MeasureRow(h, {
        id: "birthYear",
        label: born,
        onChange: figure("birthYear"),
        spoken: born,
        value: draft.birthYear,
      }),
      MeasureRow(h, {
        id: "heightCm",
        label: height,
        onChange: figure("heightCm"),
        spoken: inUnit(height, "cm"),
        unit: "cm",
        value: draft.heightCm,
      }),
      MeasureRow(h, {
        id: "weightKg",
        label: weight,
        onChange: figure("weightKg"),
        spoken: inUnit(weight, "kg"),
        unit: "kg",
        value: draft.weightKg,
      }),
      os === "ios" &&
        Text(h, "caption", "inkSecondary")
          .style({
            paddingBottom: space.sm,
            paddingHorizontal: space.lg,
            paddingTop: space.xs,
          })
          .children(t(language, "account.profile.weightFollows"))
    );
};

/** Where the usual movement comes from: Health, nothing yet, or a typical day. */
const ActivityPanel = <Msg>(
  h: Look<Msg>,
  { onLinkHealth, usualMovingKcal }: Options<Msg>
) => {
  const { language, os, scheme } = h.reads.app;
  const { space } = theme(scheme);
  const isRead = usualMovingKcal !== null;
  const words = () => {
    if (isRead) {
      return t(language, "account.profile.readFromHealth");
    }

    return t(
      language,
      os === "ios"
        ? "account.profile.noWatch"
        : "account.profile.typicalDayOnly"
    );
  };

  return h.view
    .key("activityPanel")
    .style({
      gap: space.md,
      paddingBottom: space.lg,
      paddingHorizontal: space.lg,
    })
    .children(
      Text(h, "caption", isRead ? "positiveText" : "inkSecondary").children(
        words()
      ),
      !isRead &&
        os === "ios" &&
        Button(h, {
          id: "linkHealth",
          label: t(language, "account.profile.linkHealth"),
          onPress: onLinkHealth,
          size: "compact",
          variant: "secondary",
        }).style({ alignSelf: "flex-start" })
    );
};

const MealsPanel = <Msg>(h: Look<Msg>, { draft, onChange }: Options<Msg>) => {
  const { hairline, language, scheme } = h.reads.app;
  const { color, space } = theme(scheme);

  return h.view.key("mealsPanel").children(
    Arr.map(Moment.literals, (moment) => {
      const isEaten = !Arr.contains(draft.skippedMoments, moment);
      const label = t(language, MEALS[moment]);

      return Tap(h, {
        id: moment,
        onPress: onChange(Change.Meal({ isEaten: !isEaten, moment })),
        state: { checked: isEaten },
      })
        .key(moment)
        .props({ accessibilityLabel: label, role: "checkbox" })
        .style({
          alignItems: "center",
          borderTopColor: color.line,
          borderTopWidth: hairline,
          flexDirection: "row",
          marginLeft: space.xxl,
          minHeight: 44,
          paddingRight: space.lg,
        })
        .children(
          Text(h, "body").style({ flex: 1 }).children(label),
          isEaten &&
            Icon({
              color: color.accent,
              name: "check",
              size: 17,
              weight: "bold",
            })
        );
    }),
    Text(h, "caption", "inkSecondary")
      .style({ paddingHorizontal: space.lg, paddingVertical: space.md })
      .children(t(language, "account.profile.uncheckMeal"))
  );
};

const PANELS = {
  activity: ActivityPanel,
  body: BodyPanel,
  meals: MealsPanel,
};

/** What each row says while it is closed. */
const saidOf = <Msg>(
  h: Look<Msg>,
  { draft, usualMovingKcal }: Options<Msg>
): Readonly<
  Record<
    Panel,
    {
      readonly label: string;
      readonly value: string;
      readonly spoken?: string;
    }
  >
> => {
  const { language } = h.reads.app;
  const sex = t(language, `account.sex.${draft.sex}`);
  const kg = formatKg(draft.weightKg, language);

  return {
    activity: {
      label: t(language, "account.profile.activity"),
      value:
        usualMovingKcal === null
          ? t(language, "account.profile.typicalDay")
          : t(language, "account.profile.perDay", {
              kcal: formatKcal(usualMovingKcal, language),
            }),
    },
    body: {
      label: t(language, "account.profile.you"),
      spoken: t(language, `account.profile.bodyA11y.${draft.sex}`, {
        cm: draft.heightCm,
        kg,
        sex,
        year: draft.birthYear,
      }),
      value: `${sex}, ${draft.heightCm}\u00A0cm, ${kg}\u00A0kg`,
    },
    meals: {
      label: t(language, "account.profile.meals"),
      value: Arr.join(
        Arr.flatMap(Moment.literals, (moment) =>
          Arr.contains(draft.skippedMoments, moment)
            ? []
            : [t(language, MEALS[moment])]
        ),
        ", "
      ),
    },
  };
};

/** The body, the movement and the usual meals, each opening in place. */
export const Details = <Msg>(h: Look<Msg>, options: Options<Msg>) => {
  const said = saidOf(h, options);

  return Group(h).children(
    Arr.flatMap(Panel.literals, (panel, index) => {
      const isOpen = options.open === panel;

      return [
        Disclosure(h, {
          ...said[panel],
          index,
          isOpen,
          onPress: options.onToggle(panel),
          panel,
        }),
        isOpen && PANELS[panel](h, options),
      ];
    })
  );
};
