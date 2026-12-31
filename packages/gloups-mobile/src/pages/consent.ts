import * as Alert from "@effect/ui-native/kit/Alert";
import * as BackHandler from "@effect/ui-native/kit/BackHandler";
import * as Linking from "@effect/ui-native/kit/Linking";
import * as Native from "@effect/ui-native/Native";
import { GloupsUI } from "@gloups/client/GloupsUI";
import { SavedBody } from "@gloups/client/saved";
import type { Language } from "@gloups/domain/rules/language";
import * as Arr from "effect/Array";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as Command from "effect/ui/Command";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import { PRIVACY_URL } from "#format/links";
import { t } from "#i18n/index";
import { Button } from "#kit/Button";
import { Heading, Text } from "#kit/Text";
import { theme } from "#kit/theme";
import { StartFrom } from "#session/commands";
import { Session, SessionMessage } from "#session/components/Session";
import { SignedIn } from "#session/components/SignedIn";
import { EraseEverything, NotErased } from "#session/leaving";
import { hasProfile } from "#session/place";
import { CONSENT_VERSION } from "#sync/consent";

import { AppRoute } from "../routes.ts";

const Message = UiSchema.TaggedEnum({
  Accepted: {},
  Kept: {},
  NotKept: {},
  PressedPrivacy: {},
  Declined: {},
  /** What they answered to erasing everything. */
  Answered: { erases: Schema.Boolean },
  Erased: {},
  NotErased: { why: NotErased },
});

/** Says that something did not go through. */
const said = (language: Language, what: "eraseFailed" | "saveFailed") =>
  Alert.Alert.make({
    message: t(language, `account.consent.${what}.body`),
    title: t(language, `account.consent.${what}.title`),
  }).pipe(Command.asNoop);

const POINTS = ["storage", "ai", "neverSold", "withdraw"] as const;

/** Comes before any health data is saved: it asks for an explicit yes to it. */
export const ConsentPage = Native.component({
  name: "ConsentPage",
  model: Schema.Struct({ saving: Schema.Boolean, erasing: Schema.Boolean }),
  message: Message,
  queries: {
    body: {
      query: SavedBody,
      args: ({ reads }) => ({ person: reads.person }),
    },
  },
  reads: { app: Ambient, person: SignedIn },
}).make({
  init: () => ({ erasing: false, saving: false }),
  // Android's own Back would leave the app. Someone asked again, whose meals
  // are here, came from nowhere: they are not asked to erase it all for that.
  subscriptions: ({ model, queries }) => [
    !model.saving &&
      !hasProfile(queries.body) &&
      BackHandler.onPress(Message.Declined()),
  ],
  update: {
    Accepted: ($) =>
      $.evolve({ saving: true }).run(
        GloupsUI.GiveHealthConsent.make({
          input: { person: $.reads.person, version: CONSENT_VERSION },
        }).pipe(
          Command.match({
            onFailure: () => Message.NotKept(),
            onSuccess: () => Message.Kept(),
          })
        )
      ),
    Answered: ($, { erases }) =>
      erases
        ? $.send(Session, SessionMessage.AskedToErase())
            .evolve({ erasing: true })
            .run(
              EraseEverything.make().pipe(
                Command.match({
                  onFailure: (why) => Message.NotErased({ why }),
                  onSuccess: () => Message.Erased(),
                })
              )
            )
        : $.model,
    Declined: ($) => {
      const { language } = $.reads.app;

      return hasProfile($.queries.body)
        ? $.run(
            Alert.Alert.make({
              buttons: [
                {
                  id: "cancel",
                  style: "cancel",
                  text: t(language, "common.cancel"),
                },
                {
                  id: "erase",
                  style: "destructive",
                  text: t(language, "account.consent.refuse.erase"),
                },
              ],
              message: t(language, "account.consent.refuse.body"),
              title: t(language, "account.consent.refuse.title"),
            }).pipe(
              Command.map((pressed) =>
                Message.Answered({
                  erases: Result.getOrUndefined(pressed) === "erase",
                })
              )
            )
          )
        : $.run(AppRoute.Welcome.replace().pipe(Command.asNoop));
    },
    Erased: ($) => $.send(Session, SessionMessage.Left({ why: "erased" })),
    Kept: ($) =>
      $.run(
        (hasProfile($.queries.body)
          ? StartFrom.make({ route: AppRoute.Tabs() })
          : AppRoute.Onboarding.replace()
        ).pipe(Command.asNoop)
      ),
    NotErased: ($, { why }) =>
      $.send(Session, SessionMessage.EraseFailed({ why }))
        .evolve({ erasing: false })
        .run(said($.reads.app.language, "eraseFailed")),
    NotKept: ($) =>
      $.evolve({ saving: false }).run(said($.reads.app.language, "saveFailed")),
    PressedPrivacy: ($) =>
      $.run(Linking.Open.make({ url: PRIVACY_URL }).pipe(Command.asNoop)),
  },
  view: (h, { erasing, saving }) => {
    const { insets, language, os, scheme } = h.reads.app;
    const { color, space } = theme(scheme);

    return h.view
      .style({ backgroundColor: color.background, flex: 1 })
      .children(
        h.scroll
          .style({ flex: 1 })
          .contentContainerStyle({
            flexGrow: 1,
            gap: space.md,
            paddingBottom: space.lg,
            paddingHorizontal: space.screen,
            paddingTop: insets.top + 28,
          })
          .children(
            Heading(h, "title").children(t(language, "account.consent.title")),
            Text(h, "body", "inkSecondary").children(
              t(
                language,
                os === "android"
                  ? "account.consent.intro.android"
                  : "account.consent.intro.ios"
              )
            ),
            h.view.style({ gap: space.sm }).children(
              Arr.map(POINTS, (point) =>
                Text(h, "body")
                  .key(point)
                  .children(
                    `•  ${t(language, `account.consent.points.${point}`)}`
                  )
              )
            )
          ),
        h.view
          .style({
            gap: space.xs,
            paddingBottom: insets.bottom + space.md,
            paddingHorizontal: 20,
          })
          .children(
            Button(h, {
              disabled: erasing,
              haptic: true,
              id: "accept",
              label: t(language, "account.consent.accept"),
              loading: saving,
              onPress: Message.Accepted(),
            }),
            Button(h, {
              id: "privacy",
              label: t(language, "account.consent.privacy"),
              onPress: Message.PressedPrivacy(),
              variant: "ghost",
            }),
            Button(h, {
              disabled: saving,
              id: "decline",
              label: t(language, "account.consent.decline"),
              loading: erasing,
              onPress: Message.Declined(),
              variant: "ghost",
            })
          )
      );
  },
});
