// What the pages of the kitchen draw the same way.
import * as Alert from "@effect/ui-native/kit/Alert";
import type { Language } from "@gloups/domain/rules/language";
import * as Arr from "effect/Array";
import * as Command from "effect/ui/Command";

import { CookingRow } from "#drawings/Cooking";
import { t } from "#i18n/index";
import { Button } from "#kit/Button";
import { Icon, type IconName } from "#kit/Icon";
import type { TapOptions } from "#kit/Tap";
import { Text } from "#kit/Text";
import { type Look, theme, type Tone } from "#kit/theme";

/** A white group with round corners. */
export const Card = <Msg>(h: Look<Msg>) => {
  const { color, radius } = theme(h.reads.app.scheme);

  return h.view.style({
    backgroundColor: color.card,
    borderCurve: "continuous",
    borderRadius: radius.card,
    overflow: "hidden",
  });
};

/** The part of a row past its picture, under a hairline but for the first. */
export const Line = <Msg>(h: Look<Msg>, index: number) => {
  const { hairline, scheme } = h.reads.app;
  const { color, space } = theme(scheme);

  return h.view.style({
    alignItems: "center",
    borderTopColor: color.line,
    borderTopWidth: index > 0 ? hairline : 0,
    flex: 1,
    flexDirection: "row",
    gap: space.md,
    minHeight: 50,
    paddingRight: space.lg,
    paddingVertical: space.sm,
  });
};

/** A hairline between two rows, past a picture `inset` points wide. */
export const Hairline = <Msg>(h: Look<Msg>, inset: number) => {
  const { hairline, scheme } = h.reads.app;

  return h.view.style({
    backgroundColor: theme(scheme).color.line,
    height: hairline,
    marginLeft: inset,
  });
};

/** The round tick of a list: empty until it is done. */
export const Tick = <Msg>(
  h: Look<Msg>,
  { icon = "check", on }: { readonly on: boolean; readonly icon?: IconName }
) => {
  const { color } = theme(h.reads.app.scheme);

  return h.view
    .style({
      alignItems: "center",
      backgroundColor: on ? color.primaryFill : "transparent",
      borderColor: color.line,
      borderRadius: 12,
      borderWidth: on ? 0 : 1.5,
      height: 24,
      justifyContent: "center",
      width: 24,
    })
    .children(
      on &&
        Icon({ color: color.onPrimary, name: icon, size: 13, weight: "bold" })
    );
};

/** The words of a line, struck through once it is ticked. */
export const Ticked = <Msg>(
  h: Look<Msg>,
  {
    on,
    style = "body",
  }: { readonly on: boolean; readonly style?: "body" | "bodyStrong" }
) =>
  Text(h, style, on ? "inkSecondary" : "ink").style({
    textDecorationLine: on ? "line-through" : "none",
  });

/** Small print under a card, in line with its rows. */
export const Footnote = <Msg>(h: Look<Msg>) =>
  Text(h, "caption", "inkSecondary").style({
    paddingHorizontal: theme(h.reads.app.scheme).space.lg,
  });

/** Something a screen reader says as it appears. */
export const Notice = <Msg>(h: Look<Msg>, tone: Tone = "inkSecondary") =>
  Text(h, "body", tone).prop("accessibilityLiveRegion", "polite");

/** In place of what the phone never saw, while nobody answers. */
export const Unreached = <Msg>(
  h: Look<Msg>,
  { onRetry }: { readonly onRetry: TapOptions<Msg>["onPress"] }
) => {
  const { language, scheme } = h.reads.app;

  return h.view
    .style({ alignItems: "flex-start", gap: theme(scheme).space.md })
    .children(
      Notice(h).children(t(language, "home.today.trouble.server")),
      Button(h, {
        id: "retry",
        label: t(language, "common.retry"),
        onPress: onRetry,
        size: "compact",
        variant: "secondary",
      })
    );
};

/** Says that what was pressed did not happen: nobody answered, or the phone could not keep it. */
export const sayTrouble = (language: Language, trouble: "server" | "unknown") =>
  Alert.Alert.make({
    buttons: [{ id: "ok", text: t(language, "common.ok") }],
    title: t(language, `home.today.trouble.${trouble}`),
  }).pipe(Command.asNoop);

/** Asks before something is taken away. The answer is whether to do it. */
export const confirm = (words: {
  readonly title: string;
  readonly message: string;
  readonly keep: string;
  readonly confirm: string;
}) =>
  Alert.Alert.make({
    buttons: [
      { id: "keep", style: "cancel", text: words.keep },
      { id: "confirm", style: "destructive", text: words.confirm },
    ],
    message: words.message,
    title: words.title,
  });

const LINES = [
  "fridge",
  "ideas",
  "onions",
  "sauce",
  "cheese",
  "calories",
  "lemon",
  "plate",
] as const;

/** What the loader says it does, in turn. */
export const cookingLines = (language: Language) =>
  Arr.map(LINES, (line) => t(language, `planning.cookingLoader.lines.${line}`));

/** A row still cooking, in the place an answer will take. */
export const CookingPlace = <Msg>(
  h: Look<Msg>,
  {
    id,
    index,
    label,
    size,
  }: {
    /** Its own among the rows that wait on the page. */
    readonly id: string;
    /** Its place among the rows that wait, so that they do not pulse as one. */
    readonly index: number;
    readonly label?: string | undefined;
    readonly size: number;
  }
) => {
  const { language } = h.reads.app;

  return CookingRow(h, {
    key: id,
    props: {
      delay: index * 250,
      ...(label !== undefined && { label }),
      lines: 1,
      size,
      spoken:
        label === undefined
          ? t(language, "planning.cookingLoader.preparing")
          : t(language, "planning.cookingLoader.preparingLabel", { label }),
    },
  });
};
