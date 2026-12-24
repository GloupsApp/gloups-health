import { ActivityIndicator } from "@effect/ui-native/kit/ActivityIndicator";
import * as Alert from "@effect/ui-native/kit/Alert";
import * as AppState from "@effect/ui-native/kit/AppState";
import * as Linking from "@effect/ui-native/kit/Linking";
import { Pressable } from "@effect/ui-native/kit/Pressable";
import { Switch } from "@effect/ui-native/kit/Switch";
import * as Native from "@effect/ui-native/Native";
import { SavedMe } from "@gloups/client/saved";
import { Language } from "@gloups/domain/rules/language";
import * as Arr from "effect/Array";
import * as DateTime from "effect/DateTime";
import * as Predicate from "effect/Predicate";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as Command from "effect/ui/Command";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient, AmbientMessage } from "#ambient/components/Ambient";
import {
  Offer,
  ReadOffer,
  Restored,
  RestorePurchases,
} from "#billing/commands";
import { analysesLeft, paysNow, storeOf } from "#billing/plan";
import { CoachButton } from "#cards/CoachButton";
import { formatTime } from "#format/format";
import { CONTACT_EMAIL, PRIVACY_URL, TERMS_URL, WriteTo } from "#format/links";
import { t } from "#i18n/index";
import { LanguageChoice } from "#i18n/language";
import { Group } from "#kit/Group";
import { Icon } from "#kit/Icon";
import { Scroll } from "#kit/Scroll";
import { Tap } from "#kit/Tap";
import { Heading, Text } from "#kit/Text";
import { type Look, theme } from "#kit/theme";
import { installed } from "#native/view";
import { PhoneMoment, ReadMoment } from "#profile/commands";
import { SettingsRow } from "#profile/components/SettingsRow";
import { ExportFailure, ExportJournal } from "#profile/export";
import { ChooseLanguage, ReadLanguages } from "#profile/language";
import { ReadReminders, SetReminders } from "#reminders/commands";
import { Session, SessionMessage } from "#session/components/Session";
import { SignedIn } from "#session/components/SignedIn";
import {
  CountUnsent,
  EraseEverything,
  NotErased,
  SignOut,
  Unsent,
} from "#session/leaving";

import { expo } from "../../../app.json";
import { AppRoute } from "../../routes.ts";

const Entry = Schema.Literals([
  "profile",
  "kitchen",
  "favorites",
  "offline",
  "health",
  "agents",
]);

const Message = UiSchema.TaggedEnum({
  /** The person comes to the tab, or back to the app. */
  Shown: {},
  Started: { moment: PhoneMoment },
  ReadReminders: { isOn: Schema.Boolean },
  ReadLanguages: { choice: LanguageChoice, system: Language },
  ToggledReminders: { isOn: Schema.Boolean },
  /** The phone let them, or not. */
  SetReminders: { isOn: Schema.Boolean, wanted: Schema.Boolean },
  AskedBlocked: { isBlocked: Schema.Boolean },
  AnsweredBlocked: { opens: Schema.Boolean },
  PressedLanguage: {},
  PickedLanguage: { choice: Schema.NullOr(LanguageChoice) },
  Spoke: {
    choice: LanguageChoice,
    language: Language,
    locale: Schema.String,
  },
  Opened: { entry: Entry },
  PressedSubscription: {},
  ReadOffer: { offer: Offer },
  /** The store's page of the subscription opened, or did not. */
  Managed: { opened: Schema.Boolean },
  PressedExport: {},
  Exported: { failure: Schema.NullOr(ExportFailure) },
  PressedSignOut: {},
  CountedUnsent: { unsent: Unsent },
  AnsweredSignOut: { leaves: Schema.Boolean },
  SignedOut: {},
  PressedErase: {},
  AnsweredErase: { erases: Schema.Boolean },
  Erased: {},
  NotErased: { why: NotErased },
  PressedContact: {},
  PressedLink: { url: Schema.String },
  PressedRestore: {},
  Restored: { outcome: Restored },
});
type Message = typeof Message.Type;

const Busy = Schema.Literals(["erase", "export", "restore", "signOut"]);

/** Each in its own words, so that someone lost in the other finds theirs. */
const LANGUAGE_NAME: Readonly<Record<Language, string>> = {
  en: "English",
  fr: "Français",
};

/** What each entry leads to, with its symbol. */
const ENTRIES = {
  agents: { icon: "sparkles", open: AppRoute.Agents.push, tint: "accent" },
  favorites: { icon: "star", open: AppRoute.Favorites.push, tint: "accent" },
  health: { icon: "heart", open: AppRoute.Health.push, tint: "accent" },
  kitchen: { icon: "pan", open: AppRoute.Kitchen.push, tint: "accent" },
  offline: {
    icon: "download",
    open: AppRoute.Offline.push,
    tint: "inkSecondary",
  },
  profile: { icon: "person", open: AppRoute.Profile.push, tint: "accent" },
} as const;

/** An hour of today on the phone's clock, which is when a reminder goes off. */
const hour = (now: number, hours: number, minutes: number): number =>
  DateTime.makeZonedUnsafe(now, { timeZone: DateTime.zoneMakeLocal() }).pipe(
    DateTime.setParts({ hour: hours, minute: minutes }),
    DateTime.toEpochMillis
  );

/** The build's number is only known to native, and tells testers' builds apart. */
const version = (): string => {
  const build = installed<{
    readonly platform?: { readonly ios?: { readonly buildNumber?: string } };
  }>("ExponentConstants")?.platform?.ios?.buildNumber;

  return `Gloups ${expo.version}${build === undefined ? "" : ` (${build})`}`;
};

const openPaywall = AppRoute.Paywall.push({
  search: { reason: "settings" },
}).pipe(Command.asNoop);

/** What another screen, or another day, may have changed meanwhile. */
const look = [
  ReadMoment.make().pipe(Command.map((moment) => Message.Started({ moment }))),
  ReadReminders.make().pipe(
    Command.map(({ on }) => Message.ReadReminders({ isOn: on }))
  ),
];

const cancel = (language: Language) => ({
  id: "cancel",
  style: "cancel" as const,
  text: t(language, "common.cancel"),
});

const chevronOf = (h: Look<Message>) =>
  Icon({
    color: theme(h.reads.app.scheme).color.inkTertiary,
    name: "chevron",
    size: 14,
    weight: "bold",
  });

const spinnerOf = (h: Look<Message>) =>
  ActivityIndicator(h, {
    props: { color: theme(h.reads.app.scheme).color.inkTertiary },
  });

/** The one that can still be acted on, and the one of a day nobody wrote down. */
const RemindersGroup = (
  h: Look<Message>,
  { isOn, now }: { readonly isOn: boolean; readonly now: number }
) => {
  const { app } = h.reads;
  const { language, scheme } = app;
  const { color } = theme(scheme);
  const shopping = formatTime(hour(now, 17, 40), app);
  const nothing = formatTime(hour(now, 20, 30), app);
  const label = t(language, "home.settings.reminders.label");

  return Group(h)
    .style({ marginTop: 12 })
    .children(
      SettingsRow(h, {
        control: Switch(h, {
          onToggle: ({ checked }) =>
            Message.ToggledReminders({ isOn: checked }),
          props: {
            checked: isOn,
            trackColor: { false: color.track, true: color.positive },
          },
        })
          .props({
            accessibilityHint: t(language, "home.settings.reminders.hint", {
              nothing,
              shopping,
            }),
            accessibilityLabel: label,
          })
          .style({ alignSelf: "center" }),
        icon: "bell",
        label,
      }),
      SettingsRow(h, {
        label: t(language, "home.settings.reminders.shopping"),
        value: shopping,
      }),
      SettingsRow(h, {
        label: t(language, "home.settings.reminders.nothing"),
        last: true,
        value: nothing,
      })
    );
};

const EntriesGroup = (h: Look<Message>) => {
  const { language, os } = h.reads.app;
  // Android has no Health to connect: its entry is not there at all.
  const entries = Arr.filter(
    Entry.literals,
    (entry) => entry !== "health" || os === "ios"
  );

  return Group(h)
    .style({ marginTop: 20 })
    .children(
      Arr.map(entries, (entry, index) =>
        SettingsRow(h, {
          control: chevronOf(h),
          hint: t(language, `home.settings.entries.${entry}.hint`),
          icon: ENTRIES[entry].icon,
          label: t(language, `home.settings.entries.${entry}.label`),
          last: index === entries.length - 1,
          onPress: Message.Opened({ entry }),
          tint: ENTRIES[entry].tint,
        })
      )
    );
};

const Links = (h: Look<Message>, isRestoring: boolean) => {
  const { language, scheme } = h.reads.app;
  const { space } = theme(scheme);
  const links = [
    {
      label: t(language, "home.settings.links.contact"),
      onPress: Message.PressedContact(),
    },
    {
      label: t(language, "home.settings.links.privacy"),
      onPress: Message.PressedLink({ url: PRIVACY_URL }),
    },
    {
      label: t(language, "home.settings.links.terms"),
      onPress: Message.PressedLink({ url: TERMS_URL }),
    },
    {
      label: t(
        language,
        isRestoring
          ? "home.settings.links.restoring"
          : "home.settings.links.restore"
      ),
      onPress: Message.PressedRestore(),
    },
  ];

  return h.view
    .style({
      columnGap: space.lg,
      flexDirection: "row",
      flexWrap: "wrap",
      justifyContent: "center",
    })
    .children(
      Arr.map(links, ({ label, onPress }, index) =>
        Tap(h, { id: `link:${index}`, onPress })
          .key(String(index))
          .props({ accessibilityLabel: label, role: "link" })
          .style({ justifyContent: "center", minHeight: 44 })
          .children(
            Text(h, "caption", "inkSecondary")
              .style({ textDecorationLine: "underline" })
              .children(label)
          )
      )
    );
};

/** All that is not the journal: the person, their plan, and what the phone does. */
export const SettingsTab = Native.component({
  name: "SettingsTab",
  props: Schema.Struct({
    /** The tabs are all drawn at once: this one may never be looked at. */
    shown: Schema.Boolean,
  }),
  model: Schema.Struct({
    now: Schema.Int,
    reminders: Schema.Boolean,
    choice: LanguageChoice,
    system: Language,
    busy: Schema.NullOr(Busy),
  }),
  message: Message,
  queries: {
    me: { query: SavedMe, args: ({ reads }) => ({ person: reads.person }) },
  },
  reads: { app: Ambient, person: SignedIn, session: Session },
}).make({
  init: ($) =>
    $.set({
      busy: null,
      choice: "system",
      now: 0,
      reminders: false,
      system: "en",
    }).run(
      ReadLanguages.make().pipe(Command.map(Message.ReadLanguages)),
      ...look
    ),
  onPropsChange: ({ shown }, before) =>
    shown && !before.shown ? Message.Shown() : undefined,
  subscriptions: () => [
    AppState.onChange((state) =>
      state === "active" ? Message.Shown() : undefined
    ),
  ],
  update: {
    AnsweredBlocked: ($, { opens }) =>
      opens ? $.run(Linking.OpenSettings.make().pipe(Command.asNoop)) : $.model,
    AnsweredErase: ($, { erases }) =>
      erases
        ? $.send(Session, SessionMessage.AskedToErase())
            .evolve({ busy: "erase" })
            .run(
              EraseEverything.make().pipe(
                Command.match({
                  onFailure: (why) => Message.NotErased({ why }),
                  onSuccess: () => Message.Erased(),
                })
              )
            )
        : $.model,
    AnsweredSignOut: ($, { leaves }) =>
      leaves
        ? $.evolve({ busy: "signOut" }).run(
            SignOut.make().pipe(Command.as(Message.SignedOut()))
          )
        : $.model,
    AskedBlocked: ($, { isBlocked }) => {
      const { language } = $.reads.app;

      return isBlocked
        ? $.run(
            Alert.Alert.make({
              buttons: [
                {
                  id: "later",
                  style: "cancel",
                  text: t(language, "common.later"),
                },
                { id: "open", text: t(language, "common.openSettings") },
              ],
              message: t(language, "home.settings.notificationsOff.message"),
              title: t(language, "home.settings.notificationsOff.title"),
            }).pipe(
              Command.map((pressed) =>
                Message.AnsweredBlocked({
                  opens: Result.getOrUndefined(pressed) === "open",
                })
              )
            )
          )
        : $.model;
    },
    // Signing out keeps the journal on the account. What waits for a network
    // would be lost, so the question names it.
    CountedUnsent: ($, { unsent }) => {
      const { language } = $.reads.app;
      const message = () => {
        const { areMeals, count } = unsent;

        if (count === 0) {
          return t(language, "home.settings.signOutAlert.keep");
        }

        if (count === 1) {
          return t(
            language,
            areMeals
              ? "home.settings.signOutAlert.unsentOne"
              : "home.settings.signOutAlert.changeOne"
          );
        }

        return t(
          language,
          areMeals
            ? "home.settings.signOutAlert.unsentMany"
            : "home.settings.signOutAlert.changeMany",
          { count }
        );
      };

      return $.run(
        Alert.Alert.make({
          buttons: [
            cancel(language),
            {
              id: "leave",
              style: "destructive",
              text: t(language, "home.settings.signOut.label"),
            },
          ],
          message: message(),
          title: t(language, "home.settings.signOutAlert.title"),
        }).pipe(
          Command.map((pressed) =>
            Message.AnsweredSignOut({
              leaves: Result.getOrUndefined(pressed) === "leave",
            })
          )
        )
      );
    },
    Erased: ($) => $.send(Session, SessionMessage.Left({ why: "erased" })),
    Exported: ($, { failure }) => {
      const { language } = $.reads.app;
      const done = $.evolve({ busy: null });

      return failure === null
        ? done
        : done.run(
            Alert.Alert.make({
              message:
                failure === "tooLong"
                  ? t(language, "home.settings.exportFailed.tooLong", {
                      email: CONTACT_EMAIL,
                    })
                  : t(language, "home.settings.exportFailed.message"),
              title: t(language, "home.settings.exportFailed.title"),
            }).pipe(Command.asNoop)
          );
    },
    Managed: ($, { opened }) => (opened ? $.model : $.run(openPaywall)),
    NotErased: ($, { why }) => {
      const { language } = $.reads.app;

      return $.send(Session, SessionMessage.EraseFailed({ why }))
        .evolve({ busy: null })
        .run(
          Alert.Alert.make({
            message: t(language, `account.forget.${why}`),
            title: t(language, "home.settings.forget.failedTitle"),
          }).pipe(Command.asNoop)
        );
    },
    Opened: ($, { entry }) => $.run(ENTRIES[entry].open().pipe(Command.asNoop)),
    PickedLanguage: ($, { choice }) =>
      choice === null
        ? $.model
        : $.run(
            ChooseLanguage.make({ choice }).pipe(
              Command.map((speech) => Message.Spoke({ choice, ...speech }))
            )
          ),
    PressedContact: ($) =>
      $.run(
        WriteTo.make({
          address: CONTACT_EMAIL,
          title: t($.reads.app.language, "home.settings.links.contact"),
        }).pipe(Command.asNoop)
      ),
    PressedErase: ($) => {
      const { language } = $.reads.app;

      return $.model.busy === null
        ? $.run(
            Alert.Alert.make({
              buttons: [
                cancel(language),
                {
                  id: "erase",
                  style: "destructive",
                  text: t(language, "home.settings.forget.confirm"),
                },
              ],
              message: t(language, "home.settings.forget.message"),
              title: t(language, "home.settings.forget.title"),
            }).pipe(
              Command.map((pressed) =>
                Message.AnsweredErase({
                  erases: Result.getOrUndefined(pressed) === "erase",
                })
              )
            )
          )
        : $.model;
    },
    PressedExport: ($) =>
      $.evolve({ busy: "export" }).run(
        ExportJournal.make().pipe(
          Command.match({
            onFailure: (failure) => Message.Exported({ failure }),
            onSuccess: () => Message.Exported({ failure: null }),
          })
        )
      ),
    PressedLanguage: ($) => {
      const { language, os } = $.reads.app;
      const choices = [
        {
          id: "system",
          text: t(language, "home.settings.language.systemWith", {
            language: LANGUAGE_NAME[$.model.system],
          }),
        },
        ...Arr.map(Language.literals, (one) => ({
          id: one,
          text: LANGUAGE_NAME[one],
        })),
      ];

      return $.run(
        Alert.Alert.make({
          // Android shows three buttons at most, and closes on a tap outside.
          buttons: os === "ios" ? [...choices, cancel(language)] : choices,
          cancelable: true,
          title: t(language, "home.settings.language.label"),
        }).pipe(
          Command.map((pressed) => {
            const choice = Result.getOrUndefined(pressed);

            return Message.PickedLanguage({
              choice: Schema.is(LanguageChoice)(choice) ? choice : null,
            });
          })
        )
      );
    },
    PressedLink: ($, { url }) =>
      $.run(Linking.Open.make({ url }).pipe(Command.asNoop)),
    PressedRestore: ($) =>
      $.model.busy === null
        ? $.evolve({ busy: "restore" }).run(
            RestorePurchases.make().pipe(
              Command.map((outcome) => Message.Restored({ outcome }))
            )
          )
        : $.model,
    PressedSignOut: ($) =>
      $.run(
        CountUnsent.make().pipe(
          Command.map((unsent) => Message.CountedUnsent({ unsent }))
        )
      ),
    // A subscription is managed where the store keeps it. The paywall says
    // where when the store gives no address.
    PressedSubscription: ($) =>
      paysNow({ me: $.queries.me, now: $.model.now })
        ? $.run(
            ReadOffer.make().pipe(
              Command.map((offer) => Message.ReadOffer({ offer }))
            )
          )
        : $.run(openPaywall),
    ReadLanguages: ($, languages) =>
      $.evolve({
        choice: () => languages.choice,
        system: () => languages.system,
      }),
    ReadOffer: ($, { offer: { managementUrl: url } }) =>
      $.run(
        url === null
          ? openPaywall
          : Linking.Open.make({ url }).pipe(
              Command.map((opened) =>
                Message.Managed({ opened: Result.isSuccess(opened) })
              )
            )
      ),
    ReadReminders: ($, { isOn }) => $.evolve({ reminders: isOn }),
    Restored: ($, { outcome }) => {
      const { language, os } = $.reads.app;
      const message = () => {
        if (outcome === "paid") {
          return t(language, "home.settings.restoreAlert.back");
        }

        if (outcome === "none") {
          return t(language, "home.settings.restoreAlert.none", {
            store: storeOf(os),
          });
        }

        return t(
          language,
          os === "android"
            ? "home.settings.restoreAlert.unreachableGoogle"
            : "home.settings.restoreAlert.unreachableApple"
        );
      };

      return $.evolve({ busy: null }).run(
        Alert.Alert.make({
          message: message(),
          title: t(language, "home.settings.links.restore"),
        }).pipe(Command.asNoop)
      );
    },
    SetReminders: ($, { isOn, wanted }) => {
      const set = $.evolve({ reminders: isOn });

      return wanted && !isOn
        ? set.run(
            ReadReminders.make().pipe(
              Command.map(({ blocked }) =>
                Message.AskedBlocked({ isBlocked: blocked })
              )
            )
          )
        : set;
    },
    Shown: ($) => $.run(...look),
    SignedOut: ($) =>
      $.send(Session, SessionMessage.Left({ why: "signedOut" })),
    Spoke: ($, { choice, ...speech }) =>
      $.send(Ambient, AmbientMessage.ChangedSpeech(speech)).evolve({
        choice: () => choice,
      }),
    Started: ($, { moment: { now } }) => $.evolve({ now }),
    ToggledReminders: ($, { isOn: wanted }) =>
      $.evolve({ reminders: wanted }).run(
        SetReminders.make({ on: wanted }).pipe(
          Command.map((isOn) => Message.SetReminders({ isOn, wanted }))
        )
      ),
  },
  view: (h, { busy, choice, now, reminders }) => {
    const { language, scheme } = h.reads.app;
    const { color, space } = theme(scheme);
    const { me } = h.queries;
    const { session } = h.reads;
    const pays = paysNow({ me, now });
    const email = Predicate.isTagged(session, "SignedIn")
      ? session.session.email
      : "";

    return Scroll(h).children(
      h.view
        .style({ alignItems: "center", flexDirection: "row", gap: space.sm })
        .children(
          Heading(h, "title")
            .props({
              adjustsFontSizeToFit: true,
              minimumFontScale: 0.6,
              numberOfLines: 1,
            })
            .style({ flex: 1 })
            .children(t(language, "home.settings.title")),
          CoachButton(h, {})
        ),
      RemindersGroup(h, { isOn: reminders, now }),
      Group(h)
        .style({ marginTop: 20 })
        .children(
          SettingsRow(h, {
            control: chevronOf(h),
            hint: t(language, "home.settings.language.hint"),
            icon: "globe",
            label: t(language, "home.settings.language.label"),
            last: true,
            onPress: Message.PressedLanguage(),
            tint: "inkSecondary",
            value:
              choice === "system"
                ? t(language, "home.settings.language.system")
                : LANGUAGE_NAME[choice],
          })
        ),
      EntriesGroup(h),
      Group(h)
        .style({ marginTop: 20 })
        .children(
          SettingsRow(h, {
            control: Icon({
              color: color.inkTertiary,
              name: pays ? "external" : "chevron",
              size: 14,
              weight: "bold",
            }),
            detail: pays
              ? t(language, "home.settings.subscription.paid")
              : (analysesLeft({ language, me, now }) ??
                t(language, "home.settings.subscription.free")),
            icon: "crown",
            label: t(
              language,
              pays
                ? "home.settings.subscription.manage"
                : "home.settings.subscription.yours"
            ),
            last: true,
            onPress: Message.PressedSubscription(),
          })
        ),
      Group(h)
        .style({ marginTop: 20 })
        .children(
          SettingsRow(h, {
            busy: busy === "export",
            control: busy === "export" ? spinnerOf(h) : chevronOf(h),
            disabled: busy !== null,
            hint: t(language, "home.settings.export.hint"),
            icon: "share",
            label: t(language, "home.settings.export.label"),
            onPress: Message.PressedExport(),
            tint: "inkSecondary",
          }),
          SettingsRow(h, {
            busy: busy === "signOut",
            control: busy === "signOut" ? spinnerOf(h) : chevronOf(h),
            detail: email === "" ? undefined : email,
            disabled: busy !== null,
            hint: t(language, "home.settings.signOut.hint"),
            icon: "key",
            label: t(language, "home.settings.signOut.label"),
            last: true,
            onPress: Message.PressedSignOut(),
            tint: "inkSecondary",
          })
        ),
      Text(h, "caption", "inkSecondary")
        .style({ marginTop: 6, paddingHorizontal: space.lg })
        .children(t(language, "home.settings.privacyNote")),
      // The button that makes the line above credible.
      Pressable(h, {
        element: Group(h),
        onPress: Message.PressedErase(),
        props: {
          disabled: busy !== null,
          pressedStyle: { backgroundColor: color.surface },
        },
      })
        .props({
          accessibilityLabel: t(language, "home.settings.forgetAll"),
          accessible: true,
          role: "button",
        })
        .style({
          alignItems: "center",
          justifyContent: "center",
          marginTop: 20,
          minHeight: 44,
        })
        .children(
          busy === "erase"
            ? ActivityIndicator(h, { props: { color: color.danger } })
            : Text(h, "body", "danger").children(
                t(language, "home.settings.forgetAll")
              )
        ),
      h.view
        .style({ alignItems: "center", marginTop: 20 })
        .children(
          Links(h, busy === "restore"),
          Text(h, "caption", "inkSecondary").children(version())
        )
    );
  },
});
