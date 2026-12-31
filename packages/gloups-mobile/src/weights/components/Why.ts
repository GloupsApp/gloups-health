import * as Native from "@effect/ui-native/Native";
import type { Language } from "@gloups/domain/rules/language";
import type { Progress } from "@gloups/domain/rules/progress";
import * as Schema from "effect/Schema";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import { formatKcal } from "#format/format";
import { formatDay } from "#format/progress-format";
import { t } from "#i18n/index";
import { Tap } from "#kit/Tap";
import { Text } from "#kit/Text";
import { type Look, theme } from "#kit/theme";

import { kgPerWeek } from "../headline.ts";
import { Report } from "../progress.ts";

/** Under this, in kilos a week, the arithmetic and the scale agree. */
const AGREE = 0.15;

const Message = UiSchema.TaggedEnum({ Toggled: {} });

/** Whether there is anything to explain the weight with. */
export const hasWhy = ({ balance, corrections, hunger }: Progress): boolean =>
  balance !== null || hunger.answered > 0 || corrections !== null;

/** What the estimates get wrong, said the way a person would. */
const biasLine = (
  { bias, spread }: NonNullable<Progress["corrections"]>,
  language: Language
): string => {
  const amount = Math.round(Math.abs(bias) * 100);

  if (amount < 5) {
    return t(language, "home.progress.why.bias.accurate", {
      spread: Math.round(spread * 100),
    });
  }

  return bias > 0
    ? t(language, "home.progress.why.bias.over", { amount })
    : t(language, "home.progress.why.bias.under", { amount });
};

/** How often the evenings were hungry, and on which days. */
const hungerLine = (
  { answered, factor, hungry }: Progress["hunger"],
  language: Language
): string => {
  const ending = {
    none: ".",
    protein: t(language, "home.progress.why.hungerProtein"),
    snack: t(language, "home.progress.why.hungerSnack"),
  }[factor ?? "none"];

  return `${t(language, "home.progress.why.hunger", { answered, count: hungry })}${ending}`;
};

const Figure = <Msg>(
  h: Look<Msg>,
  {
    kcal,
    label,
    raised = false,
  }: {
    readonly kcal: number;
    readonly label: string;
    readonly raised?: boolean | undefined;
  }
) => {
  const { language, scheme } = h.reads.app;
  const { color, font } = theme(scheme);

  return h.view
    .style({
      alignItems: "center",
      backgroundColor: raised ? color.surface : "transparent",
      borderRadius: 12,
      flex: 1,
      paddingVertical: 6,
    })
    .children(
      Text(h, "figure")
        .props({
          adjustsFontSizeToFit: true,
          minimumFontScale: 0.6,
          numberOfLines: 1,
        })
        .children(formatKcal(kcal, language)),
      Text(h, "body", "inkTertiary")
        .props({
          adjustsFontSizeToFit: true,
          minimumFontScale: 0.8,
          numberOfLines: 1,
        })
        .style({ ...font.bodyBold, fontSize: 14, lineHeight: 19 })
        .children(label)
    );
};

const Sign = <Msg>(h: Look<Msg>, sign: string) =>
  h.text
    .style({
      ...theme(h.reads.app.scheme).font.bodyHeavy,
      color: theme(h.reads.app.scheme).color.inkTertiary,
      fontSize: 18,
    })
    .children(sign);

/** What was spent less what was eaten, on an average day. */
const Sum = <Msg>(
  h: Look<Msg>,
  { eatenKcal, spentKcal }: NonNullable<Progress["balance"]>
) => {
  const { language } = h.reads.app;
  const gap = spentKcal - eatenKcal;

  return h.view
    .style({ alignItems: "center", flexDirection: "row", gap: 4 })
    .children(
      Figure(h, {
        kcal: spentKcal,
        label: t(language, "home.progress.why.spent"),
      }),
      Sign(h, "−"),
      Figure(h, {
        kcal: eatenKcal,
        label: t(language, "home.progress.why.eaten"),
      }),
      Sign(h, "="),
      Figure(h, {
        kcal: Math.abs(gap),
        label:
          gap >= 0
            ? t(language, "home.progress.why.under")
            : t(language, "home.progress.why.over"),
        raised: true,
      })
    );
};

/** The sum, then whether the scale agrees with it, and why it may not. */
const Balance = (
  h: Look<typeof Message.Type>,
  {
    balance,
    now,
    open,
  }: {
    readonly balance: NonNullable<Progress["balance"]>;
    readonly now: number;
    readonly open: boolean;
  }
) => {
  const { language } = h.reads.app;
  const { expectedKgPerWeek, nextReview, observedKgPerWeek } = balance;
  const expected = kgPerWeek({ language, rate: expectedKgPerWeek });
  const drift =
    observedKgPerWeek === null ? 0 : observedKgPerWeek - expectedKgPerWeek;
  const disagrees = Math.abs(drift) >= AGREE;

  const scale =
    observedKgPerWeek === null
      ? t(language, "home.progress.why.expected", { expected })
      : disagrees
        ? t(language, "home.progress.why.disagrees", {
            expected,
            observed: kgPerWeek({ language, rate: observedKgPerWeek }),
          })
        : t(language, "home.progress.why.agrees", { expected });
  const burns =
    drift > 0
      ? t(language, "home.progress.why.burnsLess")
      : t(language, "home.progress.why.burnsMore");
  const review =
    nextReview === null
      ? ""
      : ` ${t(language, "home.progress.why.nextReview", {
          date: formatDay(nextReview, { language, now }),
        })}`;

  return [
    Text(h, "body", "inkTertiary")
      .style({ fontSize: 15, lineHeight: 20 })
      .children(t(language, "home.progress.why.perDay")),
    Sum(h, balance),
    Text(h, "body", "inkOnSurface").children(scale),
    disagrees &&
      Tap(h, {
        id: "why",
        onPress: Message.Toggled(),
        state: { expanded: open },
      })
        .style({
          alignSelf: "flex-start",
          justifyContent: "center",
          minHeight: 44,
        })
        .children(
          Text(h, "label", "accentText").children(
            t(language, "home.progress.why.whyLink")
          )
        ),
    disagrees &&
      open &&
      Text(h, "body", "inkOnSurface").children(`${burns}${review}`),
  ];
};

/**
 * Why the weight moves the way it does: the sum the daily objective is built
 * on, whether the scale agrees with it, then the evenings.
 */
export const Why = Native.component({
  name: "Why",
  props: Schema.Struct({ report: Report, now: Schema.Int }),
  model: Schema.Struct({ open: Schema.Boolean }),
  message: Message,
  reads: { app: Ambient },
}).make({
  init: () => ({ open: false }),
  update: { Toggled: ($) => $.evolve({ open: (open) => !open }) },
  view: (h, { open }) => {
    const { language, scheme } = h.reads.app;
    const { space } = theme(scheme);
    const { now, report } = h.props;
    const { balance, corrections, hunger } = report;

    return h.view
      .style({
        gap: 12,
        paddingBottom: space.lg,
        paddingHorizontal: space.lg,
        paddingTop: space.xs,
      })
      .children(
        balance !== null && Balance(h, { balance, now, open }),
        hunger.answered > 0 &&
          Text(h, "body", "inkOnSurface").children(
            hungerLine(hunger, language)
          ),
        corrections !== null &&
          Text(h, "body", "inkTertiary")
            .style({ fontSize: 15, lineHeight: 20 })
            .children(
              t(language, "home.progress.why.corrections", {
                bias: biasLine(corrections, language),
              })
            )
      );
  },
});
