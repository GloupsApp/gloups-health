import { ActivityIndicator } from "@effect/ui-native/kit/ActivityIndicator";
import * as Alert from "@effect/ui-native/kit/Alert";
import { Switch } from "@effect/ui-native/kit/Switch";
import * as Native from "@effect/ui-native/Native";
import { GloupsUI } from "@gloups/client/GloupsUI";
import {
  OfflineCountry,
  OfflineManifest,
} from "@gloups/domain/Catalogue.external";
import type { Language } from "@gloups/domain/rules/language";
import * as Arr from "effect/Array";
import * as DateTime from "effect/DateTime";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as Command from "effect/ui/Command";
import * as Router from "effect/ui/Router";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import { FetchCatalogue, HearOf, RemoveCatalogue } from "#catalogue/commands";
import { Card } from "#catalogue/components/Rows";
import { CatalogueHere } from "#catalogue/queries/CatalogueHere";
import type { CatalogueState } from "#catalogue/services/OfflineCatalogue";
import { dateFormat, formatNumber } from "#i18n/format";
import { t } from "#i18n/index";
import { Icon } from "#kit/Icon";
import { Scroll } from "#kit/Scroll";
import { Segmented } from "#kit/Segmented";
import { Sheet } from "#kit/Sheet";
import { Tap } from "#kit/Tap";
import { Heading, Text } from "#kit/Text";
import { type Look, theme } from "#kit/theme";

const Message = UiSchema.TaggedEnum({
  AnsweredRemoval: { removes: Schema.Boolean },
  /** The one to bring, or null after a no. */
  AnsweredSwitch: { manifest: Schema.NullOr(OfflineManifest) },
  /** Of a country the phone does not hold. Null when there is none, or no answer. */
  HeardOf: {
    country: OfflineCountry,
    manifest: Schema.NullOr(OfflineManifest),
  },
  PickedCountry: { country: OfflineCountry },
  PressedClose: {},
  PressedUpdate: {},
  Toggled: { on: Schema.Boolean },
});

const MEGABYTE = 1024 * 1024;
const megabytes = (bytes: number) => Math.round(bytes / MEGABYTE);

const countryName = (country: OfflineCountry, language: Language) =>
  t(language, `account.offline.countries.${country}`);

/** The day a catalogue was built: its version says when. */
const dayOf = (version: string, locale: string): string =>
  Option.match(DateTime.make(version), {
    onNone: () => version,
    onSome: (built) =>
      dateFormat({ day: "numeric", month: "long" }, locale).format(
        DateTime.toEpochMillis(built)
      ),
  });

interface Standing {
  readonly state: CatalogueState;
  readonly manifest: OfflineManifest | null;
}

/** Where the catalogue stands: on its way, on the phone, or ready to fetch. */
const statusOf = <Msg>(
  h: Look<Msg>,
  { manifest, state: { arriving, held } }: Standing
): string => {
  const { language, locale } = h.reads.app;

  if (arriving !== null) {
    return arriving.percent === null
      ? t(language, "account.offline.downloading")
      : t(language, "account.offline.downloadingPercent", {
          percent: arriving.percent,
        });
  }

  if (held !== null) {
    return t(language, "account.offline.installed", {
      date: dayOf(held.version, locale),
      products: formatNumber(held.products, locale),
    });
  }

  return manifest === null
    ? t(language, "account.offline.unavailable")
    : t(language, "account.offline.available", {
        megabytes: megabytes(manifest.bytes),
        products: formatNumber(manifest.products, locale),
      });
};

/** A bar stuck at nought reads as a failure, and a spinner as work. */
const Progress = <Msg>(h: Look<Msg>, percent: number | null) => {
  const { color, radius, space } = theme(h.reads.app.scheme);

  return h.view
    .style({ paddingBottom: space.lg, paddingHorizontal: space.lg })
    .children(
      percent === null
        ? ActivityIndicator(h, { props: { color: color.accent } })
        : h.view
            .style({
              backgroundColor: color.track,
              borderRadius: radius.pill,
              height: 6,
              overflow: "hidden",
            })
            .children(
              h.view.style({
                backgroundColor: color.primaryFill,
                height: "100%",
                width: `${percent}%`,
              })
            )
    );
};

const Update = <Msg>(
  h: Look<Msg>,
  { onPress, version }: { readonly version: string; readonly onPress: Msg }
) => {
  const { hairline, language, locale, scheme } = h.reads.app;
  const { color, space } = theme(scheme);
  const label = t(language, "account.offline.update", {
    date: dayOf(version, locale),
  });

  return h.view.style({ paddingLeft: space.lg }).children(
    Tap(h, { id: "update", onPress: () => onPress })
      .prop("accessibilityLabel", label)
      .style({
        borderTopColor: color.line,
        borderTopWidth: hairline,
        justifyContent: "center",
        minHeight: 48,
        paddingRight: space.lg,
      })
      .children(Text(h, "body", "accentText").children(label))
  );
};

const nothing: CatalogueState = {
  arriving: null,
  failed: false,
  held: null,
  suggested: "fr",
};

/**
 * The products of a country, kept on the phone to scan with no network. The
 * download goes on when the sheet closes, and shows again when it opens.
 */
export const OfflinePage = Native.component({
  name: "OfflinePage",
  model: Schema.Struct({
    /** Chosen while the phone holds none. */
    picked: Schema.NullOr(OfflineCountry),
  }),
  message: Message,
  reads: { app: Ambient },
  queries: {
    here: { args: () => ({}), query: CatalogueHere },
    latest: {
      args: ({ model, queries }) =>
        queries.here.pipe(
          AsyncResult.value,
          Option.map(({ held, suggested }) => ({
            input: { country: held?.country ?? model.picked ?? suggested },
          })),
          Option.getOrUndefined
        ),
      // One country's size must not stand for another's.
      dropPrevious: true,
      query: GloupsUI.OfflineManifest,
    },
  },
}).make({
  init: () => ({ picked: null }),
  update: ($, message) => {
    const { language } = $.reads.app;
    const state = $.queries.here.pipe(
      AsyncResult.value,
      Option.getOrElse(() => nothing)
    );
    const latest = $.queries.latest.pipe(
      AsyncResult.value,
      Option.getOrElse(() => null)
    );
    const fetch = (manifest: OfflineManifest | null) =>
      manifest === null
        ? $.model
        : $.run(FetchCatalogue.make({ manifest }).pipe(Command.asNoop));

    return Message.match(message, {
      AnsweredRemoval: ({ removes }) =>
        removes
          ? // The page stays on the country it showed.
            $.evolve({
              picked: (picked) => state.held?.country ?? picked,
            }).run(RemoveCatalogue.make({}).pipe(Command.asNoop))
          : $.model,
      AnsweredSwitch: ({ manifest }) => fetch(manifest),
      HeardOf: ({ country, manifest }) => {
        const { held } = state;
        const name = countryName(country, language);

        if (manifest === null) {
          return $.run(
            Alert.Alert.make({
              title: t(language, "account.offline.countryUnavailable", {
                country: name,
              }),
            }).pipe(Command.asNoop)
          );
        }

        return $.run(
          Alert.Alert.make({
            buttons: [
              {
                id: "cancel",
                style: "cancel",
                text: t(language, "common.cancel"),
              },
              {
                id: "switch",
                text: t(language, "account.offline.switchConfirm"),
              },
            ],
            message: t(language, "account.offline.switchBody", {
              country: countryName(held?.country ?? country, language),
              megabytes: megabytes(manifest.bytes),
            }),
            title: t(language, "account.offline.switchTitle", {
              country: name,
            }),
          }).pipe(
            Command.map((pressed) =>
              Message.AnsweredSwitch({
                manifest:
                  Result.getOrUndefined(pressed) === "switch" ? manifest : null,
              })
            )
          )
        );
      },
      // With none held, it only says which one the switch brings. With one held,
      // the other replaces it, so what it weighs is said first.
      PickedCountry: ({ country }) => {
        if (state.held === null) {
          return $.evolve({ picked: () => country });
        }

        return country === state.held.country
          ? $.model
          : $.run(
              HearOf.make({ country }).pipe(
                Command.map((manifest) =>
                  Message.HeardOf({ country, manifest })
                )
              )
            );
      },
      PressedClose: () => $.run(Router.Back.make({}).pipe(Command.asNoop)),
      PressedUpdate: () => fetch(latest),
      Toggled: ({ on }) =>
        on
          ? fetch(latest)
          : $.run(
              Alert.Alert.make({
                buttons: [
                  {
                    id: "cancel",
                    style: "cancel",
                    text: t(language, "common.cancel"),
                  },
                  {
                    id: "remove",
                    style: "destructive",
                    text: t(language, "common.delete"),
                  },
                ],
                message: t(language, "account.offline.removeBody"),
                title: t(language, "account.offline.removeTitle"),
              }).pipe(
                Command.map((pressed) =>
                  Message.AnsweredRemoval({
                    removes: Result.getOrUndefined(pressed) === "remove",
                  })
                )
              )
            ),
    });
  },
  view: (h, { picked }) => {
    const { language, scheme } = h.reads.app;
    const { color, space } = theme(scheme);
    const state = h.queries.here.pipe(
      AsyncResult.value,
      Option.getOrElse(() => nothing)
    );
    const manifest = h.queries.latest.pipe(
      AsyncResult.value,
      Option.getOrElse(() => null)
    );
    const { arriving, failed, held, suggested } = state;
    const isBusy = arriving !== null;
    const country = held?.country ?? picked ?? suggested;
    const name = countryName(country, language);
    const isStale =
      held !== null && manifest !== null && manifest.version !== held.version;
    const note = Text(h, "caption", "inkSecondary").style({
      paddingHorizontal: space.lg,
    });

    return Sheet(h, {
      children: Scroll(h, { sheet: true })
        .contentContainerStyle({ gap: space.xl, paddingTop: space.xs })
        .children(
          h.view
            .style({ gap: space.xs, paddingHorizontal: space.xs })
            .children(
              Heading(h, "title").children(
                t(language, "account.offline.title")
              ),
              Text(h, "body", "inkSecondary").children(
                t(language, "account.offline.intro")
              )
            ),
          h.view.style({ gap: 6 }).children(
            Card(h).children(
              h.view
                .style({
                  alignItems: "center",
                  flexDirection: "row",
                  gap: space.md,
                  minHeight: 60,
                  paddingHorizontal: space.lg,
                  paddingVertical: 10,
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
                      Icon({
                        color: color.inkOnSurface,
                        name: "barcode",
                        size: 18,
                      })
                    ),
                  h.view.style({ flex: 1 }).children(
                    Text(h, "bodyStrong").children(
                      t(language, "account.offline.catalog", {
                        country: name,
                      })
                    ),
                    Text(h, "caption", "inkSecondary")
                      .prop("accessibilityLiveRegion", "polite")
                      .children(statusOf(h, { manifest, state }))
                  ),
                  Switch(h, {
                    onToggle: ({ checked }) => Message.Toggled({ on: checked }),
                    props: {
                      checked: held !== null || isBusy,
                      // One that is held can go without a network.
                      disabled: isBusy || (held === null && manifest === null),
                      trackColor: {
                        false: color.line,
                        true: color.primaryFill,
                      },
                    },
                  })
                    .prop(
                      "accessibilityLabel",
                      t(language, "account.offline.switchLabel", {
                        country: name,
                      })
                    )
                    // On its own it goes to the top of the row.
                    .style({ alignSelf: "center" })
                ),
              isBusy && Progress(h, arriving.percent),
              isStale &&
                !isBusy &&
                Update(h, {
                  onPress: Message.PressedUpdate(),
                  version: manifest.version,
                })
            ),
            failed &&
              Text(h, "caption", "danger")
                .prop("accessibilityLiveRegion", "polite")
                .style({ paddingHorizontal: space.lg })
                .children(t(language, "account.offline.failed")),
            note.children(t(language, "account.offline.wifi"))
          ),
          h.view.style({ gap: 6 }).children(
            Heading(h, "label", "inkSecondary")
              .style({ paddingHorizontal: space.lg })
              .children(t(language, "account.offline.countryTitle")),
            Segmented(h, {
              disabled: isBusy,
              id: "country",
              onPick: (one: OfflineCountry) =>
                Message.PickedCountry({ country: one }),
              options: Arr.map(OfflineCountry.literals, (one) => ({
                label: countryName(one, language),
                value: one,
              })),
              value: country,
            }),
            note.children(t(language, "account.offline.countryHint"))
          )
        ),
      done: true,
      onClose: Message.PressedClose(),
    });
  },
});
