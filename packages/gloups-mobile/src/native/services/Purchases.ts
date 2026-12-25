import * as Native from "@effect/ui-native/Native";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Ref from "effect/Ref";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";

import app from "../../../app.json" with { type: "json" };
import { codeOf, NativeError, turbo } from "./Module.ts";

/** The person closed the store's sheet: there is nothing to tell them. */
export class PurchaseCancelled extends Schema.TaggedError<
  PurchaseCancelled,
  { readonly brand: unique symbol }
>()("PurchaseCancelled", {}) {}

/** No one is signed in to the store, or it offers no subscription. */
export class PurchasesUnavailable extends Schema.TaggedError<
  PurchasesUnavailable,
  { readonly brand: unique symbol }
>()("PurchasesUnavailable", {}) {}

/** The subscription, bought from the phone's store. */
export class Purchases extends Context.Service<
  Purchases,
  {
    /**
     * Whom a purchase unlocks: the server knows this id from the store's
     * events. When the store cannot be told now, what is asked below tells it
     * first, so nothing is ever bought for someone else.
     */
    readonly signIn: (personId: string) => Effect.Effect<void, NativeError>;
    /** So the next purchase does not unlock the person who left. */
    readonly signOut: Effect.Effect<void, NativeError>;
    /** As the store writes it for this person, with its currency. */
    readonly monthlyPrice: Effect.Effect<
      string,
      NativeError | PurchasesUnavailable
    >;
    readonly buyMonthly: Effect.Effect<
      void,
      NativeError | PurchaseCancelled | PurchasesUnavailable
    >;
    readonly restore: Effect.Effect<void, NativeError | PurchasesUnavailable>;
    /** Where to change or end the subscription. Null before any purchase. */
    readonly managementUrl: Effect.Effect<
      string | null,
      NativeError | PurchasesUnavailable
    >;
  }
>()("@gloups/mobile/native/services/Purchases") {}

interface Package {
  readonly identifier: string;
  readonly presentedOfferingContext: unknown;
  readonly product: { readonly priceString: string };
}

interface RNPurchases {
  readonly setLogHandler: () => void;
  readonly setupPurchases: (
    apiKey: string,
    personId: string,
    completedBy: "REVENUECAT",
    userDefaultsSuiteName: undefined,
    storeKitVersion: "DEFAULT",
    useAmazon: false,
    store: undefined,
    galaxyBillingMode: undefined,
    showInAppMessages: true,
    entitlementVerification: "DISABLED",
    pendingPrepaidPlans: false,
    diagnostics: false,
    collectDeviceIdentifiers: true,
    preferredLocale: undefined,
    externalPurchaseLinks: false,
    externalPurchasesInSimulator: true
  ) => void;
  readonly isConfigured: () => Promise<boolean>;
  readonly logIn: (personId: string) => Promise<unknown>;
  readonly logOut: () => Promise<unknown>;
  readonly getOfferings: () => Promise<{
    readonly current: { readonly monthly: Package | null } | null;
  }>;
  readonly purchasePackage: (
    identifier: string,
    offeringContext: unknown,
    productChange: undefined,
    promotionalOffer: null,
    googleInfo: null
  ) => Promise<unknown>;
  readonly restorePurchases: () => Promise<unknown>;
  readonly getCustomerInfo: () => Promise<{
    readonly managementURL: string | null;
  }>;
}

const { revenueCatAndroidKey, revenueCatKey } = app.expo.extra;

/** The store's own name for a purchase the person backed out of. */
const CANCELLED = "1";

const store = turbo<RNPurchases>("RNPurchases");

/**
 * The arguments the library's own `configure` sends. Its log would name the
 * person: once `setLogHandler` is called, it goes to JavaScript, where no one
 * reads it.
 */
const setup = Effect.fnUntraced(function* (personId: string) {
  const { os } = yield* Native.Device;

  yield* store("setup", (native) => {
    native.setLogHandler();
    native.setupPurchases(
      os === "android" ? revenueCatAndroidKey : revenueCatKey,
      personId,
      "REVENUECAT",
      undefined,
      "DEFAULT",
      false,
      undefined,
      undefined,
      true,
      "DISABLED",
      false,
      false,
      true,
      undefined,
      false,
      true
    );
  });
});

const offeredMonthly = Effect.flatMap(
  store("offerings", (native) => native.getOfferings()),
  ({ current }) => {
    const found = current?.monthly;

    return found === undefined || found === null
      ? Effect.fail(PurchasesUnavailable.make({}))
      : Effect.succeed(found);
  }
);

export const layer = Layer.effect(
  Purchases,
  Effect.gen(function* () {
    /** One at a time, so a slow answer about one person never names the next. */
    const turn = yield* Semaphore.make(1);
    const signedIn = yield* Ref.make<string | null>(null);
    /** Whom the store was last told of. */
    const known = yield* Ref.make<string | null>(null);

    const identify = Effect.gen(function* () {
      const personId = yield* Ref.get(signedIn);

      if (personId === null) {
        return yield* PurchasesUnavailable.make({});
      }

      if (personId !== (yield* Ref.get(known))) {
        // Native kills the app if it is asked anything else before its setup.
        const isSetUp = yield* store("isConfigured", (native) =>
          native.isConfigured()
        );
        yield* isSetUp
          ? store("logIn", (native) => native.logIn(personId))
          : setup(personId);
        yield* Ref.set(known, personId);
      }
    }).pipe(Semaphore.withPermit(turn));

    const monthly = Effect.andThen(identify, offeredMonthly);

    return Purchases.of({
      signIn: (personId) =>
        Ref.set(signedIn, personId).pipe(
          Effect.andThen(identify),
          // It was just said, unless they already left.
          Effect.catchTag("PurchasesUnavailable", () => Effect.void)
        ),
      signOut: Effect.gen(function* () {
        yield* Ref.set(signedIn, null);

        if ((yield* Ref.getAndSet(known, null)) !== null) {
          yield* store("logOut", (native) => native.logOut());
        }
      }).pipe(Semaphore.withPermit(turn)),
      monthlyPrice: Effect.map(monthly, ({ product }) => product.priceString),
      buyMonthly: Effect.flatMap(
        monthly,
        ({ identifier, presentedOfferingContext }) =>
          store("purchase", (native) =>
            native.purchasePackage(
              identifier,
              presentedOfferingContext,
              undefined,
              null,
              null
            )
          ).pipe(
            Effect.catchIf(
              (error) => codeOf(error) === CANCELLED,
              () => Effect.fail(PurchaseCancelled.make({}))
            )
          )
      ).pipe(Effect.asVoid),
      restore: Effect.andThen(
        identify,
        store("restore", (native) => native.restorePurchases())
      ).pipe(Effect.asVoid),
      managementUrl: Effect.andThen(
        identify,
        store("customerInfo", (native) => native.getCustomerInfo())
      ).pipe(Effect.map(({ managementURL }) => managementURL)),
    });
  })
);

/** What a test's store answers. */
export interface TestPurchases {
  /** None offers no subscription. */
  readonly price?: string;
  readonly managementUrl?: string;
  /** How a purchase ends when it is not bought. */
  readonly refusal?: NativeError | PurchaseCancelled;
  /** Why nothing can be restored. */
  readonly unreachable?: NativeError;
  /** Collects whom the store was told of. */
  readonly told?: string[];
}

export const layerTest = ({
  price,
  managementUrl,
  refusal,
  told = [],
  unreachable,
}: TestPurchases = {}): Layer.Layer<Purchases> => {
  const offered =
    price === undefined
      ? Effect.fail(PurchasesUnavailable.make({}))
      : Effect.succeed(price);

  return Layer.succeed(
    Purchases,
    Purchases.of({
      signIn: (personId) => Effect.sync(() => void told.push(`in ${personId}`)),
      signOut: Effect.sync(() => void told.push("out")),
      monthlyPrice: offered,
      buyMonthly: Effect.andThen(
        offered,
        refusal === undefined ? Effect.void : Effect.fail(refusal)
      ),
      restore:
        unreachable === undefined ? Effect.void : Effect.fail(unreachable),
      managementUrl: Effect.succeed(managementUrl ?? null),
    })
  );
};
