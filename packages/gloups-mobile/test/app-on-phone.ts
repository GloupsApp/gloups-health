import "./native-views/react-native.ts";
import * as InMemory from "@alchemy.run/domain/InMemory";
import type * as Native from "@effect/ui-native/Native";
import * as NativeRouter from "@effect/ui-native/NativeRouter";
import { TestDevice } from "@effect/ui-native/testing";
import { PhotoServer } from "@gloups/client/photos";
import { Account } from "@gloups/domain/Account/Account.aggregate";
import { GiveHealthConsent } from "@gloups/domain/Account/GiveHealthConsent.command";
import { Me } from "@gloups/domain/Account/Me.view";
import { Body } from "@gloups/domain/Body/Body.aggregate";
import { BodySheet } from "@gloups/domain/Body/BodySheet.view";
import { SaveProfile } from "@gloups/domain/Body/SaveProfile.command";
import { CurrentPerson } from "@gloups/domain/CurrentPerson.context";
import { Gloups, GloupsHandlers } from "@gloups/domain/Gloups.model";
import { GloupsApi } from "@gloups/domain/GloupsApi.api";
import { PersonId } from "@gloups/domain/Person.id";
import { Session, Unauthorized } from "@gloups/domain/Session.middleware";
import { Silence } from "@gloups/domain/testing/silence";
import { eventually } from "@gloups/domain/testing/turns";
import { Throttle } from "@gloups/domain/Throttle.middleware";
import * as Arr from "effect/Array";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as KeyValueStore from "effect/persistence/KeyValueStore";
import * as Rec from "effect/Record";
import * as RpcClientError from "effect/rpc/RpcClientError";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";
import { Locator, Play, TestHost } from "effect/ui/testing";

import { App, props } from "../src/App.ts";
import * as Files from "../src/native/services/Files.ts";
import * as Haptics from "../src/native/services/Haptics.ts";
import * as HealthStore from "../src/native/services/HealthStore.ts";
import * as KeepAwake from "../src/native/services/KeepAwake.ts";
import * as Locales from "../src/native/services/Locales.ts";
import { NativeError } from "../src/native/services/Module.ts";
import * as Notifications from "../src/native/services/Notifications.ts";
import * as Photos from "../src/native/services/Photos.ts";
import * as Purchases from "../src/native/services/Purchases.ts";
import * as SecureStore from "../src/native/services/SecureStore.ts";
import * as SignInSheets from "../src/native/services/SignInSheets.ts";
import * as Sqlite from "../src/native/services/Sqlite.ts";
import * as Storage from "../src/native/services/Storage.ts";
import * as SystemBackground from "../src/native/services/SystemBackground.ts";
import * as Widget from "../src/native/services/Widget.ts";
import * as ReminderCommands from "../src/reminders/commands.ts";
import { RemindersLive } from "../src/reminders/Reminders.ts";
import { AppRoute, linkedPath } from "../src/routes.ts";
import * as SessionCommands from "../src/session/commands.ts";
import { phoneCatalogue } from "../src/session/phone-catalogue.ts";
import { Connection } from "../src/session/services/Connection.ts";
import { KeptSessionLive } from "../src/session/services/KeptSession.ts";
import { OpenJournalLive } from "../src/session/services/OpenJournal.ts";
import { POLICY } from "../src/session/services/policy-notice.ts";
import { CONSENT_VERSION } from "../src/sync/consent.ts";
import * as WaitingPhotos from "../src/sync/WaitingPhotos.ts";
import {
  type Answering,
  answering,
  client,
  ORIGIN,
  signInServer,
} from "./session/server.ts";
import { makeNetwork, type Network, now, overNetwork } from "./sync/journal.ts";

export const sheets = Locator.tag("rnsModalScreen");

/** The sheet on top: the last one drawn. */
export const topSheet = Locator.make("the sheet on top", (root) =>
  Arr.takeRight(Locator.all(root, sheets), 1)
);

export const sam = PersonId.make("sam");

/** Their session, as every build keeps it. */
export const kept = (person: string) =>
  `{"email":"${person}@example.test","token":"${person}.signature","userId":"${person}"}`;

/** What a test looks at, and changes, of a phone and of the server it reaches. */
export interface Home {
  readonly keychain: Map<string, string>;
  /** A locked phone keeps its keychain closed. */
  readonly lock: { isClosed: boolean };
  readonly files: Map<string, Uint8Array>;
  readonly scheduled: Map<string, Notifications.Reminder>;
  readonly healthMeals: Map<string, HealthStore.MealExport>;
  readonly widget: Widget.TestWidget;
  readonly signIn: Answering;
  /** Whose sessions the server knows no more. */
  readonly refused: Set<string>;
  /** How erasing an account ends: `unheard` when only the answer is lost. */
  readonly erasing: { ends: "well" | "unasked" | "unheard" };
  /** Between this phone and the journal. */
  readonly network: Network;
  /** What no network carries. */
  readonly unasked: Set<"DaySheet" | "SaveProfile" | "ChangeKitchen">;
  /** What the server takes, and never answers. */
  readonly silent: Set<"SaveProfile">;
  /** The sheets that say nothing new: what is shown of them is from before. */
  readonly late: Set<"BodySheet" | "Me">;
  /** The photos the server was asked to remove. */
  readonly takenBack: string[];
  /** What the store and Google were told, in order. */
  readonly told: string[];
  /** What the app wrote on this phone before it starts. */
  readonly stored: Record<string, string>;
  /** What the journal waits for as it opens. */
  readonly opens: Effect.Effect<void>;
}

/** The phone of someone who has just installed the app. */
export const newHome = (): Home => ({
  erasing: { ends: "well" },
  files: new Map(),
  healthMeals: new Map(),
  keychain: new Map(),
  late: new Set(),
  lock: { isClosed: false },
  network: makeNetwork(),
  opens: Effect.void,
  refused: new Set(),
  scheduled: new Map(),
  silent: new Set(),
  signIn: answering(),
  stored: { "gloups.policy": POLICY },
  takenBack: [],
  told: [],
  unasked: new Set(),
  widget: {},
});

const away = RpcClientError.RpcClientError.make({
  reason: RpcClientError.RpcClientDefect.make({
    cause: "away",
    message: "away",
  }),
});

/** The journal of everyone, which each session opens as its own person. */
const connection = ({
  erasing,
  late,
  network,
  opens,
  refused,
  silent,
  takenBack,
  unasked,
}: Home) =>
  Layer.effect(
    Connection,
    Effect.gen(function* () {
      const journal =
        yield* Effect.context<Layer.Success<ReturnType<typeof modelAt>>>();

      return Connection.of({
        open: ({ person }) =>
          Layer.merge(
            Effect.andThen(opens, GloupsApi.Client).pipe(
              Effect.map((api) => ({
                ...api,
                EraseAccount: Effect.fnUntraced(function* (
                  ...asked: Parameters<typeof api.EraseAccount>
                ) {
                  if (erasing.ends === "unasked") {
                    return yield* away;
                  }

                  const receipt = yield* api.EraseAccount(...asked);

                  return erasing.ends === "unheard" ? yield* away : receipt;
                }),
                BodySheet: {
                  ...api.BodySheet,
                  watch: (...asked: Parameters<typeof api.BodySheet.watch>) =>
                    Stream.filter(
                      api.BodySheet.watch(...asked),
                      () => !late.has("BodySheet")
                    ),
                },
                DaySheet: {
                  ...api.DaySheet,
                  snapshot: (
                    ...asked: Parameters<typeof api.DaySheet.snapshot>
                  ) =>
                    unasked.has("DaySheet")
                      ? away
                      : api.DaySheet.snapshot(...asked),
                },
                Me: {
                  ...api.Me,
                  watch: (...asked: Parameters<typeof api.Me.watch>) =>
                    Stream.filter(
                      api.Me.watch(...asked),
                      () => !late.has("Me")
                    ),
                },
                SaveProfile: (...asked: Parameters<typeof api.SaveProfile>) =>
                  silent.has("SaveProfile")
                    ? Effect.never
                    : unasked.has("SaveProfile")
                      ? away
                      : api.SaveProfile(...asked),
                ChangeKitchen: (
                  ...asked: Parameters<typeof api.ChangeKitchen>
                ) =>
                  unasked.has("ChangeKitchen")
                    ? away
                    : api.ChangeKitchen(...asked),
              })),
              Layer.effect(GloupsApi.Client),
              (server) => Layer.provide(overNetwork(network), server),
              Layer.provide(GloupsApi.layerClientInProcess),
              Layer.provide([
                Layer.succeed(Session, (effect) =>
                  Effect.suspend(() =>
                    refused.has(person)
                      ? Unauthorized.make()
                      : Effect.provideService(effect, CurrentPerson, {
                          personId: person,
                        })
                  )
                ),
                Layer.succeed(Throttle, (effect) => effect),
              ]),
              Layer.provide(Layer.succeedContext(journal))
            ),
            Layer.succeed(
              PhotoServer,
              PhotoServer.of({
                remove: (key) => Effect.sync(() => void takenBack.push(key)),
                save: () => Effect.void,
              })
            )
          ),
        origin: ORIGIN,
      });
    })
  );

/** The journal of everyone, on a server whose clock says `at`. */
const modelAt = (at: number) =>
  Gloups.layer(GloupsHandlers).pipe(
    Layer.provideMerge(
      Layer.suspend(() => InMemory.make({ now: () => at }).layer)
    ),
    Layer.provide(Silence)
  );

/** Someone who has agreed to what is kept, and said who they are. */
const known = (person: PersonId, version = CONSENT_VERSION) =>
  Effect.gen(function* () {
    const accounts = yield* Account;
    const bodies = yield* Body;
    yield* accounts.send(GiveHealthConsent.make({ person, version }));
    yield* bodies.send(
      SaveProfile.make({
        person,
        profile: {
          activityLevel: "light",
          birthYear: 1990,
          expecting: false,
          goal: "lose",
          heightCm: 175,
          rateKgPerWeek: 0.5,
          sex: "male",
          skippedMoments: [],
          targetWeightKg: 70,
          timeZone: "Europe/Paris",
          weightKg: 75,
        },
      })
    );

    // The sheets of the journal follow what is written, a moment later.
    const me = yield* Me;
    const sheet = yield* BodySheet;
    const isShown = Effect.zipWith(
      me.get(Account.ref(person)),
      sheet.get(Body.ref(person)),
      (account, body) =>
        Option.exists(account, ({ consent }) => consent !== null) &&
        Option.exists(body, ({ profile }) => profile !== null)
    );
    yield* Effect.sleep("2 millis").pipe(
      Effect.andThen(isShown),
      Effect.repeat({ until: (shown) => shown }),
      TestClock.withLive
    );
  }).pipe(
    Effect.provideService(CurrentPerson, { personId: person }),
    Effect.orDie
  );

const keychainOf = ({ keychain, lock }: Home) =>
  Layer.effect(
    SecureStore.SecureStore,
    Effect.gen(function* () {
      const store = yield* SecureStore.SecureStore;

      return {
        ...store,
        get: (key: string) =>
          Effect.suspend(() =>
            lock.isClosed
              ? NativeError.make({
                  cause: "locked",
                  method: "get",
                  module: "ExpoSecureStore",
                })
              : store.get(key)
          ),
      };
    })
  ).pipe(Layer.provide(SecureStore.layerTest(keychain)));

export interface PhoneOptions {
  readonly link?: string;
  readonly os: "ios" | "android";
  readonly windows?: Native.Color[];
  /** Built anew for each test. By default, sam is signed in and known. */
  readonly home?: () => Home;
  readonly purchases?: Purchases.TestPurchases;
  readonly sheets?: SignInSheets.TestSheets;
  readonly health?: HealthStore.TestHealth;
  /** What sam agreed to, and when: a server's clock does not move in a test. */
  readonly agreed?: { readonly at?: number; readonly version?: number };
}

/** Sam's phone, signed in. */
export const samsHome = (): Home => {
  const home = newHome();
  home.keychain.set("gloups.session", kept("sam"));

  return home;
};

/** The phone of the test, for what no service tells. */
export class AtHome extends Context.Service<AtHome, Home>()(
  "@gloups/mobile/test/app-on-phone/AtHome"
) {}

/**
 * A phone that reads French, and writes its window's colours to `windows`. The
 * app is started by `link` when there is one.
 */
export const phone = ({
  agreed = {},
  health,
  home: makeHome = samsHome,
  link,
  os,
  purchases,
  sheets: answers,
  windows = [],
}: PhoneOptions) =>
  Layer.unwrap(
    Effect.sync(() => {
      const home = makeHome();
      const device = Layer.mergeAll(
        TestDevice.layer(os).pipe(
          Layer.tap((built) =>
            Effect.sync(() => {
              Context.get(built, TestDevice.TestDevice).setInitialURL(link);
            })
          )
        ),
        Files.layerTest({ entries: home.files }),
        HealthStore.layerTest({ ...health, meals: home.healthMeals }),
        Haptics.layerTest(),
        KeepAwake.layerTest(),
        Locales.layerTest([
          { languageCode: "fr", languageTag: "fr-CA", regionCode: "CA" },
        ]),
        Notifications.layerTest({ scheduled: home.scheduled }),
        Photos.layerTest(null),
        Purchases.layerTest({ ...purchases, told: home.told }),
        keychainOf(home),
        SignInSheets.layerTest({ ...answers, told: home.told }),
        Storage.layerMemory.pipe(
          Layer.tap((built) =>
            Effect.orDie(
              Effect.forEach(
                Rec.toEntries(home.stored),
                ([key, value]) =>
                  Context.get(built, KeyValueStore.KeyValueStore).set(
                    key,
                    value
                  ),
                { concurrency: 1, discard: true }
              )
            )
          )
        ),
        // No catalogue is held, so no file is ever opened.
        Layer.succeed(Sqlite.Sqlite, {
          open: () => Effect.die("no database on this phone"),
        }),
        SystemBackground.layerTest(windows),
        Widget.layerTest(home.widget),
        client(home.signIn),
        Layer.succeed(AtHome, home)
      );

      return Layer.mergeAll(
        ReminderCommands.layer,
        SessionCommands.layer,
        Layer.effectDiscard(known(sam, agreed.version))
      ).pipe(
        Layer.provideMerge(phoneCatalogue),
        Layer.provideMerge(
          NativeRouter.layer({ prefixes: linkedPath, routes: AppRoute })
        ),
        Layer.provideMerge(
          Layer.mergeAll(
            connection(home).pipe(
              Layer.provideMerge(modelAt(agreed.at ?? now))
            ),
            KeptSessionLive,
            OpenJournalLive,
            RemindersLive,
            signInServer(home.signIn),
            WaitingPhotos.layer
          )
        ),
        Layer.provideMerge(device),
        Layer.provideMerge(TestHost.layer())
      );
    })
  );

/** The whole app on that phone. */
export const app = Effect.gen(function* () {
  const device = yield* TestDevice.TestDevice;
  const play = yield* Play.make(App, props);
  return {
    device,
    home: yield* AtHome,
    play,
    open: (path: string) =>
      Effect.andThen(
        Effect.sync(() => {
          device.receiveURL(`gloups://${path}`);
        }),
        TestHost.settle
      ),
  };
});

/** Waits for what the journal answers when it can. */
export const soon = <A, E, R>(step: Effect.Effect<A, E, R>) =>
  TestHost.settle.pipe(Effect.andThen(step), eventually);
