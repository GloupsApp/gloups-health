import * as Animation from "@effect/ui-native/kit/Animation";
import type { Food } from "@gloups/domain/rules/meal";
import { formatQuantity } from "@gloups/domain/rules/units";
import * as Arr from "effect/Array";
import * as Num from "effect/Number";

import { formatCalories, formatKcal } from "#format/format";
import { t } from "#i18n/index";
import { Glass } from "#kit/Glass";
import { Group } from "#kit/Group";
import { arrive, spring } from "#kit/motion";
import { Heading, Text } from "#kit/Text";
import { type Look, theme } from "#kit/theme";

import { Beat } from "./Beat.ts";
import { rule } from "./look.ts";
import { PlatePicture } from "./PlatePicture.ts";

/** How many lines are sketched before anything has come back. */
const SKETCHED = 3;

/** One after the other, never in step. */
const beats = (ms: number, index: number, apart: number) =>
  Animation.timing({ delay: index * apart, duration: ms });

/** Three dots that rise in turn. */
const Dots = <Msg>(h: Look<Msg>) => {
  const { reduceMotion, scheme } = h.reads.app;
  const { color } = theme(scheme);

  return Beat(h, {
    key: "dots",
    props: { ms: reduceMotion ? null : 550 },
    view: ({ up }) =>
      h.view.style({ flexDirection: "row", gap: 4 }).children(
        Arr.makeBy(3, (index) =>
          h.view
            .key(String(index))
            .pipe(
              Animation.style(
                {
                  opacity: up || reduceMotion ? 1 : 0.45,
                  transform: [{ translateY: up ? -4 : 0 }],
                },
                beats(550, index, 160)
              )
            )
            .style({
              backgroundColor: color.accent,
              borderRadius: 999,
              height: 7,
              width: 7,
            })
        )
      ),
  });
};

const WIDTHS = ["72%", "54%", "63%"] as const;

/**
 * Lines not written yet, drawn at the size they will have. The shape of the
 * meal shows up before its figures do, which is what makes the wait short.
 */
const Sketches = <Msg>(h: Look<Msg>, written: number) => {
  const { reduceMotion, scheme } = h.reads.app;
  const { color, space } = theme(scheme);
  const bar = { backgroundColor: color.track, borderRadius: 999, height: 11 };

  return Beat(h, {
    key: "sketches",
    props: { ms: reduceMotion ? null : 800 },
    view: ({ up }) =>
      h.view.children(
        Arr.map(
          Arr.drop(
            Arr.makeBy(SKETCHED, (index) => index),
            written
          ),
          (index) =>
            h.view
              .key(String(index))
              .pipe(
                Animation.style(
                  { opacity: up || reduceMotion ? 0.85 : 0.4 },
                  beats(800, index, 220)
                )
              )
              .style({
                ...rule(h, index > 0),
                alignItems: "center",
                flexDirection: "row",
                gap: space.md,
                minHeight: 48,
                paddingRight: space.lg,
              })
              .children(
                h.view
                  .style({ flex: 1 })
                  .children(h.view.style({ ...bar, width: WIDTHS[index] })),
                h.view.style({ ...bar, width: 46 })
              )
        )
      ),
  });
};

const kcalOf = (foods: readonly Food[]) =>
  Num.sumAll(Arr.map(foods, ({ portion }) => portion.kcal));

/** A total on its way, with the words that say so. */
const Total = <Msg>(
  h: Look<Msg>,
  { foods, says }: { readonly foods: readonly Food[]; readonly says: string }
) =>
  h.view
    .style({ alignItems: "baseline", flexDirection: "row", gap: 6 })
    .children(
      Text(h, "figure")
        .props({
          adjustsFontSizeToFit: true,
          minimumFontScale: 0.6,
          numberOfLines: 1,
        })
        .style({ flexShrink: 1 })
        .children(formatKcal(kcalOf(foods), h.reads.app.language)),
      Text(h, "caption", "inkSecondary").children(says)
    );

/** Scattered without ever moving: the same food keeps the same spot. */
const PINS = [
  { side: "left", top: "16%" },
  { side: "right", top: "40%" },
  { side: "left", top: "58%" },
  { side: "right", top: "30%" },
  { side: "right", top: "70%" },
  { side: "left", top: "48%" },
] as const;

/**
 * The wait, spent on the photo rather than on a spinner: each food that comes
 * back pins itself on it, in glass, and the total climbs in the capsule below.
 * It also says what was recognised, which is the fastest way to notice what
 * was missed.
 */
const OnThePhoto = <Msg>(
  h: Look<Msg>,
  {
    foods,
    mealId,
    photo,
  }: {
    readonly foods: readonly Food[];
    readonly mealId: string;
    readonly photo: string;
  }
) => {
  const { app } = h.reads;
  const { language, scheme } = app;
  const { overlay, radius, space } = theme(scheme);

  const pins = Arr.map(foods, ({ name, portion }, index) => {
    const { side, top } = PINS[index % PINS.length] ?? PINS[0];

    return (
      h.view
        .key(String(index))
        // Glass cannot arrive through a fade, so the pins grow in.
        .pipe(
          Animation.style(
            { transform: [{ scale: 1 }] },
            spring(app, "settle"),
            { transform: [{ scale: 0 }] }
          )
        )
        .style({ [side]: 16, maxWidth: "72%", position: "absolute", top })
        .children(
          Glass(h)
            .style({
              borderRadius: radius.pill,
              paddingHorizontal: 12,
              paddingVertical: 7,
            })
            .children(
              Text(h, "meta")
                .prop("numberOfLines", 1)
                .children(`${name} · ${formatCalories(portion.kcal, language)}`)
            )
        )
    );
  });

  const capsule = Glass(h)
    .style({
      alignItems: "center",
      borderRadius: radius.pill,
      flexDirection: "row",
      gap: 10,
      minHeight: 48,
      paddingHorizontal: 18,
    })
    .children(
      Arr.isReadonlyArrayEmpty(foods)
        ? [
            Dots(h),
            Text(h, "label").children(
              t(language, "logging.analysingSheet.lookingAtPlate")
            ),
          ]
        : Total(h, {
            foods,
            says: t(language, "logging.analysingSheet.calGoingOn"),
          })
    );

  return h.view
    .style({
      aspectRatio: 3 / 4,
      backgroundColor: overlay.camera,
      borderCurve: "continuous",
      borderRadius: radius.card,
      overflow: "hidden",
    })
    .children(
      PlatePicture(h, { key: mealId, props: { mealId, photo } }),
      pins,
      h.view
        .style({
          alignItems: "center",
          bottom: space.lg,
          left: 0,
          position: "absolute",
          right: 0,
        })
        .children(capsule)
    );
};

const FoodLine = <Msg>(
  h: Look<Msg>,
  { food, index }: { readonly food: Food; readonly index: number }
) => {
  const { app } = h.reads;
  const { space } = theme(app.scheme);
  const { kcal, quantity, unit } = food.portion;

  return h.view
    .key(String(index))
    .pipe(arrive(app))
    .style({
      ...rule(h, index > 0),
      alignItems: "center",
      flexDirection: "row",
      gap: space.md,
      minHeight: 48,
      paddingRight: space.lg,
      paddingVertical: 11,
    })
    .children(
      Text(h, "body").style({ flex: 1 }).children(food.name),
      Text(h, "caption", "inkSecondary").children(
        formatQuantity(quantity, unit, app.language)
      ),
      Text(h, "body", "inkSecondary").children(
        formatCalories(kcal, app.language)
      )
    );
};

/** The foods of a sentence, one under the other as they are read. */
const InWords = <Msg>(
  h: Look<Msg>,
  { foods, says }: { readonly foods: readonly Food[]; readonly says: string }
) => {
  const { language, scheme } = h.reads.app;
  const { space } = theme(scheme);
  const isFirst = Arr.isReadonlyArrayEmpty(foods);

  return h.view.style({ gap: space.lg }).children(
    h.view
      .style({
        alignItems: "center",
        flexDirection: "row",
        gap: 10,
        paddingHorizontal: space.xs,
      })
      .children(
        Dots(h),
        Heading(h, "heading").children(
          t(
            language,
            isFirst
              ? "logging.analysingSheet.looking"
              : "logging.analysingSheet.continuing"
          )
        )
      ),
    isFirst &&
      says !== "" &&
      Text(h, "body", "inkSecondary")
        .style({ paddingHorizontal: space.xs })
        .children(t(language, "logging.analysingSheet.quoted", { what: says })),
    Group(h)
      .style({ paddingLeft: space.lg })
      .children(
        Arr.map(foods, (food, index) => FoodLine(h, { food, index })),
        foods.length < SKETCHED && Sketches(h, foods.length),
        !isFirst &&
          h.view
            .style({
              ...rule(h, true),
              alignItems: "center",
              flexDirection: "row",
              justifyContent: "space-between",
              minHeight: 56,
              paddingRight: space.lg,
            })
            .children(
              Text(h, "label", "inkSecondary").children(
                t(language, "logging.analysingSheet.runningTotal")
              ),
              Total(h, { foods, says: "cal" })
            )
      )
  );
};

/** What is read of a meal, while it is read. */
export const Analysing = <Msg>(
  h: Look<Msg>,
  {
    foods,
    mealId,
    photo,
    says,
  }: {
    readonly mealId: string;
    /** Recognised so far. The answer has the last word. */
    readonly foods: readonly Food[];
    /** Where the server keeps the photo, null for a sentence. */
    readonly photo: string | null;
    /** What was written. */
    readonly says: string;
  }
) => {
  const { language, scheme } = h.reads.app;
  const { space } = theme(scheme);

  return h.view
    .props({
      accessibilityLabel: t(language, "logging.analysingSheet.busy"),
      accessibilityState: { busy: true },
      accessible: true,
    })
    .style({
      paddingHorizontal: space.screen,
      paddingTop: photo === null ? space.lg : space.sm,
    })
    .children(
      photo === null
        ? InWords(h, { foods, says })
        : OnThePhoto(h, { foods, mealId, photo })
    );
};
