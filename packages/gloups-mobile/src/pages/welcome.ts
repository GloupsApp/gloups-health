import * as Native from "@effect/ui-native/Native";
import * as Arr from "effect/Array";
import * as Predicate from "effect/Predicate";
import * as Schema from "effect/Schema";
import * as Command from "effect/ui/Command";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import { GloupMark } from "#drawings/GloupMark";
import { t } from "#i18n/index";
import { Button } from "#kit/Button";
import { DishArt } from "#kit/DishArt";
import { Glass } from "#kit/Glass";
import { Tap } from "#kit/Tap";
import { Heading, Text } from "#kit/Text";
import { type Look, theme } from "#kit/theme";
import { LARGEST_IN_BAR } from "#kit/typography";
import { Session } from "#session/components/Session";

import { AppRoute } from "../routes.ts";

const Message = UiSchema.TaggedEnum({ Started: {}, HasAccount: {} });

/** What a photo of a meal becomes. */
const SAMPLE = [
  { kcal: 240, name: "rice", tint: "carb" },
  { kcal: 198, name: "chicken", tint: "protein" },
  { kcal: 128, name: "sauce", tint: "fat" },
] as const;

const Sample = <Msg>(h: Look<Msg>) => {
  const { hairline, language, scheme } = h.reads.app;
  const { color, radius, space } = theme(scheme);

  return h.view
    .props({
      accessibilityLabel: t(language, "account.welcome.sampleLabel"),
      accessible: true,
    })
    .style({
      backgroundColor: color.card,
      borderCurve: "continuous",
      borderRadius: radius.card,
      padding: space.md,
    })
    .children(
      h.view
        .style({ alignItems: "center", flexDirection: "row", gap: 11 })
        .children(
          DishArt(h, { radius: 14, size: 50, title: "Poulet curry" }),
          h.view
            .style({ flex: 1 })
            .children(
              Text(h, "bodyStrong").children(
                t(language, "account.welcome.sample.title")
              ),
              Text(h, "caption", "inkSecondary").children(
                t(language, "account.welcome.sample.items")
              )
            ),
          Text(h, "figure")
            .props({
              adjustsFontSizeToFit: true,
              minimumFontScale: 0.6,
              numberOfLines: 1,
            })
            .style({ flexShrink: 1 })
            .children("566", Text(h, "meta", "inkSecondary").children(" cal"))
        ),
      h.view
        .style({
          backgroundColor: color.surface,
          borderRadius: 14,
          marginTop: space.md,
          paddingHorizontal: space.md,
        })
        .children(
          Arr.map(SAMPLE, ({ kcal, name, tint }, index) =>
            h.view
              .key(name)
              .style({
                alignItems: "center",
                borderTopColor: color.line,
                borderTopWidth: index === 0 ? 0 : hairline,
                flexDirection: "row",
                gap: space.sm,
                minHeight: 36,
              })
              .children(
                h.view.style({
                  backgroundColor: color[tint],
                  borderRadius: 3,
                  height: 16,
                  width: 6,
                }),
                Text(h, "label", "inkOnSurface")
                  .style({ flex: 1, fontWeight: "400" })
                  .children(t(language, `account.welcome.sample.${name}`)),
                Text(h, "label").children(`${kcal}\u00A0cal`)
              )
          )
        )
    );
};

/** The first screen of whoever has no account here yet. */
export const WelcomePage = Native.component({
  name: "WelcomePage",
  model: Schema.Null,
  message: Message,
  reads: { app: Ambient, session: Session },
}).make({
  init: () => null,
  update: {
    HasAccount: ($) =>
      $.run(
        AppRoute.SignIn.replace({ search: { mode: "sign-in" } }).pipe(
          Command.asNoop
        )
      ),
    // Someone signed in already, who stepped back from the consent, goes back
    // to it.
    Started: ($) =>
      $.run(
        (Predicate.isTagged($.reads.session, "SignedIn")
          ? AppRoute.Consent.replace()
          : AppRoute.SignIn.replace({ search: {} })
        ).pipe(Command.asNoop)
      ),
  },
  view: (h) => {
    const { insets, language, os, scheme } = h.reads.app;
    const { color, space } = theme(scheme);
    const start = t(language, "account.welcome.start");

    return h.view
      .style({ backgroundColor: color.background, flex: 1 })
      .children(
        h.scroll
          .style({ flex: 1 })
          .contentContainerStyle({
            flexGrow: 1,
            paddingBottom: space.lg,
            paddingHorizontal: space.screen,
            paddingTop: insets.top + 28,
          })
          .children(
            h.view
              .style({ alignItems: "center", paddingHorizontal: space.sm })
              .children(
                GloupMark(h, { props: { enter: true, size: 72 } }),
                // Larger, its longest word would break in two.
                Heading(h, "title")
                  .prop("maxFontSizeMultiplier", LARGEST_IN_BAR)
                  .style({ marginTop: 20, textAlign: "center" })
                  .children(t(language, "account.welcome.title")),
                Text(h, "body", "inkSecondary")
                  .style({ marginTop: 10, maxWidth: 330, textAlign: "center" })
                  .children(t(language, "account.welcome.subtitle"))
              ),
            h.view
              .style({
                flex: 1,
                justifyContent: "center",
                paddingVertical: space.xl,
              })
              .children(Sample(h))
          ),
        h.view
          .style({
            gap: space.xs,
            paddingBottom: insets.bottom + space.md,
            paddingHorizontal: 20,
          })
          .children(
            Tap(h, { haptic: true, id: "start", onPress: Message.Started() })
              .prop("accessibilityLabel", start)
              .children(
                Glass(h, { interactive: true, tint: color.primaryFill })
                  .style({
                    alignItems: "center",
                    borderRadius: 25,
                    justifyContent: "center",
                    minHeight: 50,
                  })
                  .children(
                    Text(h, "button", "onPrimary")
                      .prop("maxFontSizeMultiplier", 1.3)
                      .children(start)
                  )
              ),
            Button(h, {
              id: "haveAccount",
              label: t(language, "account.welcome.haveAccount"),
              onPress: Message.HasAccount(),
              variant: "ghost",
            }),
            Text(h, "caption", "inkSecondary")
              .style({ textAlign: "center" })
              .children(
                t(
                  language,
                  os === "android"
                    ? "account.welcome.footnote.android"
                    : "account.welcome.footnote.ios"
                )
              )
          )
      );
  },
});
