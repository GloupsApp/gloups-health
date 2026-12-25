import * as Linking from "@effect/ui-native/kit/Linking";
import * as Native from "@effect/ui-native/Native";
import { SavedMe } from "@gloups/client/saved";
import * as Arr from "effect/Array";
import * as Schema from "effect/Schema";
import * as Command from "effect/ui/Command";
import * as Router from "effect/ui/Router";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import {
  Bought,
  BuyMonthly,
  Offer,
  ReadOffer,
  Restored,
  RestorePurchases,
} from "#billing/commands";
import { paysNow, storeOf } from "#billing/plan";
import { formatFreeAgain } from "#format/format";
import { PRIVACY_URL, TERMS_URL } from "#format/links";
import { t } from "#i18n/index";
import { beside } from "#kit/beside";
import { BottomBar } from "#kit/BottomBar";
import { Button } from "#kit/Button";
import { Group } from "#kit/Group";
import { Icon } from "#kit/Icon";
import { Scroll } from "#kit/Scroll";
import { Sheet } from "#kit/Sheet";
import { Tap } from "#kit/Tap";
import { Heading, Text } from "#kit/Text";
import { type Look, theme } from "#kit/theme";
import { SignedIn } from "#session/components/SignedIn";
import { PhoneTime, ReadTime } from "#sync/clock";

import { AppRoute } from "../routes.ts";

const Message = UiSchema.TaggedEnum({
  Started: { moment: PhoneTime },
  ReadOffer: { offer: Offer },
  PressedBuy: {},
  Bought: { outcome: Bought },
  PressedRestore: {},
  Restored: { outcome: Restored },
  PressedManage: {},
  PressedLink: { url: Schema.String },
  PressedClose: {},
});
type Message = typeof Message.Type;

const Note = Schema.Literals([
  "failed",
  "none",
  "pending",
  "restored",
  "unavailable",
  "unreachable",
]);

const noteOf = (h: Look<Message>, note: typeof Note.Type): string => {
  const { language, os } = h.reads.app;

  switch (note) {
    case "failed": {
      return t(language, "account.paywall.purchaseFailed");
    }

    case "none": {
      return t(language, "account.paywall.noneFound", { store: storeOf(os) });
    }

    case "pending": {
      return t(language, "account.paywall.purchasePending");
    }

    case "restored": {
      return t(language, "account.paywall.restored");
    }

    case "unavailable": {
      return t(language, "account.paywall.offerUnavailable");
    }

    default: {
      return t(
        language,
        os === "android"
          ? "account.paywall.unreachable.googlePlay"
          : "account.paywall.unreachable.appStore"
      );
    }
  }
};

const close = Router.Back.make({}).pipe(Command.asNoop);

/** What someone who pays finds here. */
const Paid = (h: Look<Message>, managementUrl: string | null) => {
  const { language, os, scheme } = h.reads.app;
  const { space } = theme(scheme);

  return [
    Scroll(h, { sheet: true }).children(
      h.view.style({ gap: space.md, paddingTop: space.sm }).children(
        Heading(h, "title")
          .style({ textAlign: "center" })
          .children(t(language, "account.paywall.paid.title")),
        Text(h, "body", "inkSecondary")
          .style({ textAlign: "center" })
          .children(
            t(language, "account.paywall.paid.body", { store: storeOf(os) })
          )
      )
    ),
    managementUrl !== null &&
      BottomBar(h).children(
        Button(h, {
          icon: "external",
          id: "manage",
          label: t(language, "account.paywall.paid.manage"),
          onPress: Message.PressedManage(),
        })
      ),
  ];
};

/** What it costs, and what it gives. */
const Plan = (h: Look<Message>, price: string | null) => {
  const { fill, row } = beside(h);
  const { hairline, language, scheme } = h.reads.app;
  const { color, space } = theme(scheme);

  return Group(h)
    .style({ marginTop: space.xl })
    .children(
      h.view
        .style({
          alignItems: "center",
          gap: space.md,
          minHeight: 52,
          paddingHorizontal: space.lg,
          paddingVertical: space.sm,
          ...row,
        })
        .children(
          Text(h, "bodyStrong")
            .style(fill)
            .children(t(language, "account.paywall.plan")),
          price !== null &&
            Text(h, "body", "inkSecondary").children(
              t(language, "account.paywall.perMonth", { price })
            )
        ),
      Arr.map(["photos", "coach"] as const, (line) =>
        h.view
          .key(line)
          .style({
            alignItems: "center",
            borderTopColor: color.line,
            borderTopWidth: hairline,
            flexDirection: "row",
            gap: space.md,
            marginLeft: space.lg,
            minHeight: 48,
            paddingRight: space.lg,
            paddingVertical: space.sm,
          })
          .children(
            Icon({
              color: color.accentText,
              name: "check",
              size: 17,
              weight: "bold",
            }),
            Text(h, "body")
              .style({ flex: 1 })
              .children(t(language, `account.paywall.included.${line}`))
          )
      )
    );
};

/**
 * What the stores require beside a subscription: what renews, how to stop it,
 * the terms, and a way to restore it.
 */
const Legal = (h: Look<Message>, price: string | null) => {
  const { language, os, scheme } = h.reads.app;
  const { color, font, space } = theme(scheme);
  const store = storeOf(os);
  const links = [
    { name: "terms", onPress: Message.PressedLink({ url: TERMS_URL }) },
    { name: "privacy", onPress: Message.PressedLink({ url: PRIVACY_URL }) },
    { name: "restore", onPress: Message.PressedRestore() },
  ] as const;

  return [
    h.text
      .style({
        ...font.body,
        color: color.inkSecondary,
        fontSize: 11,
        lineHeight: 14,
        textAlign: "center",
      })
      .children(
        price === null
          ? t(language, "account.paywall.legal", { store })
          : t(language, "account.paywall.legalWithPrice", { price, store })
      ),
    h.view
      .style({
        columnGap: space.md,
        flexDirection: "row",
        flexWrap: "wrap",
        justifyContent: "center",
      })
      .children(
        Arr.map(links, ({ name, onPress }) =>
          Tap(h, { id: name, onPress })
            .key(name)
            .props({
              accessibilityLabel: t(language, `account.paywall.links.${name}`),
              role: "link",
            })
            .style({ justifyContent: "center", minHeight: 44 })
            .children(
              h.text
                .style({
                  ...font.body,
                  color: color.inkSecondary,
                  fontSize: 12,
                  lineHeight: 16,
                  textDecorationLine: "underline",
                })
                .children(t(language, `account.paywall.links.${name}`))
            )
        )
      ),
  ];
};

/** The subscription: offered, or already theirs. */
export const PaywallPage = Native.component({
  name: "PaywallPage",
  props: Schema.Struct(AppRoute.routes.Paywall.search),
  model: Schema.Struct({
    now: Schema.Int,
    offer: Offer,
    busy: Schema.Boolean,
    note: Schema.NullOr(Note),
  }),
  message: Message,
  queries: {
    me: { query: SavedMe, args: ({ reads }) => ({ person: reads.person }) },
  },
  reads: { app: Ambient, person: SignedIn },
}).make({
  init: ($) =>
    $.set({
      busy: false,
      note: null,
      now: 0,
      offer: { managementUrl: null, price: null },
    }).run(
      ReadTime.make().pipe(
        Command.map((moment) => Message.Started({ moment }))
      ),
      // Nothing is shown of a price until the store says it.
      ReadOffer.make().pipe(
        Command.map((offer) => Message.ReadOffer({ offer }))
      )
    ),
  update: {
    Bought: ($, { outcome }) => {
      if (outcome === "paid") {
        return $.run(close);
      }

      return $.evolve({
        busy: false,
        note: outcome === "cancelled" ? null : outcome,
      });
    },
    PressedBuy: ($) =>
      $.model.busy
        ? $.model
        : $.evolve({ busy: true, note: null }).run(
            BuyMonthly.make().pipe(
              Command.map((outcome) => Message.Bought({ outcome }))
            )
          ),
    PressedClose: ($) => $.run(close),
    PressedLink: ($, { url }) =>
      $.run(Linking.Open.make({ url }).pipe(Command.asNoop)),
    PressedManage: ($) => {
      const { managementUrl: url } = $.model.offer;

      return url === null
        ? $.model
        : $.run(Linking.Open.make({ url }).pipe(Command.asNoop));
    },
    PressedRestore: ($) =>
      $.model.busy
        ? $.model
        : $.evolve({ busy: true, note: null }).run(
            RestorePurchases.make().pipe(
              Command.map((outcome) => Message.Restored({ outcome }))
            )
          ),
    ReadOffer: ($, { offer }) => $.evolve({ offer: () => offer }),
    Restored: ($, { outcome }) =>
      $.evolve({
        busy: false,
        note: outcome === "paid" ? "restored" : outcome,
      }),
    Started: ($, { moment: { now } }) => $.evolve({ now }),
  },
  view: (h, { busy, note, now, offer: { managementUrl, price } }) => {
    const { language, largeText, scheme } = h.reads.app;
    const { space } = theme(scheme);
    // What brought them here is said first.
    const { reason = "settings" } = h.props;

    if (paysNow({ me: h.queries.me, now })) {
      return Sheet(h, {
        children: Paid(h, managementUrl),
        onClose: Message.PressedClose(),
      });
    }

    const legal = Legal(h, price);

    return Sheet(h, {
      children: [
        Scroll(h, { sheet: true }).children(
          h.view
            .style({
              gap: space.sm,
              paddingHorizontal: space.sm,
              paddingTop: space.xs,
            })
            .children(
              Heading(h, "heading")
                .style({ textAlign: "center" })
                .children(
                  t(language, `account.paywall.reasons.${reason}.title`)
                ),
              Text(h, "body", "inkSecondary")
                .style({ textAlign: "center" })
                .children(t(language, `account.paywall.reasons.${reason}.body`))
            ),
          Plan(h, price),
          Text(h, "caption", "inkSecondary")
            .style({ marginTop: space.md, paddingHorizontal: space.lg })
            .children(t(language, "account.paywall.alwaysFree")),
          // Said before they pay: a subscription does not lift this one.
          Text(h, "caption", "inkSecondary")
            .style({ marginTop: space.sm, paddingHorizontal: space.lg })
            .children(
              t(language, "account.paywall.shared", {
                time: formatFreeAgain(now, h.reads.app),
              })
            ),
          // Under the buttons it would leave the offer no room.
          largeText && h.view.style({ marginTop: space.lg }).children(legal)
        ),
        BottomBar(h)
          .style({ gap: space.xs })
          .children(
            note !== null &&
              Text(h, "caption", "inkOnSurface")
                .prop("accessibilityLiveRegion", "polite")
                .style({ textAlign: "center" })
                .children(noteOf(h, note)),
            Button(h, {
              id: "subscribe",
              label: t(language, "account.paywall.subscribe"),
              loading: busy,
              onPress: Message.PressedBuy(),
            }),
            Button(h, {
              id: "stay",
              label: t(language, `account.paywall.reasons.${reason}.stay`),
              onPress: Message.PressedClose(),
              variant: "ghost",
            }).style({ minHeight: 44 }),
            !largeText && legal
          ),
      ],
      onClose: Message.PressedClose(),
    });
  },
});
