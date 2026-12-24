// Apple's and Google's own sheets. Each gives a token that says who the person
// is, which the server checks.
import * as Native from "@effect/ui-native/Native";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";

import app from "../../../app.json" with { type: "json" };
import { codeOf, expo, NativeError, turbo, uuid } from "./Module.ts";

/** The person closed the sheet: there is nothing to tell them. */
export class SignInCancelled extends Schema.TaggedError<
  SignInCancelled,
  { readonly brand: unique symbol }
>()("SignInCancelled", {}) {}

/** What the server needs to know the person by. */
export interface AppleToken {
  readonly token: string;
  /**
   * Apple signs its hash into the token, so a token caught on its way cannot be
   * played again.
   */
  readonly nonce: string;
}

export class SignInSheets extends Context.Service<
  SignInSheets,
  {
    /** False where Apple has no sheet of its own. */
    readonly appleAvailable: Effect.Effect<boolean>;
    readonly apple: Effect.Effect<AppleToken, NativeError | SignInCancelled>;
    readonly google: Effect.Effect<string, NativeError | SignInCancelled>;
    /** Google would offer the last account again. Never fails. */
    readonly forgetGoogle: Effect.Effect<void>;
  }
>()("@gloups/mobile/native/services/SignInSheets") {}

interface ExpoAppleAuthentication {
  readonly isAvailableAsync: () => Promise<boolean>;
  readonly requestAsync: (options: {
    /** 0 is the name, 1 the address. */
    readonly requestedScopes: readonly [1];
    readonly nonce: string;
    /** 1 is a sign-in. */
    readonly requestedOperation: 1;
  }) => Promise<{ readonly identityToken: string | null }>;
}

interface ExpoCrypto {
  readonly digestStringAsync: (
    algorithm: "SHA-256",
    text: string,
    options: { readonly encoding: "hex" }
  ) => Promise<string>;
}

interface GoogleSignin {
  readonly getConstants: () => { readonly SIGN_IN_CANCELLED: string };
  readonly configure: (options: {
    readonly iosClientId: string;
    readonly webClientId: string;
  }) => Promise<void>;
  readonly playServicesAvailable: (offerUpdate: true) => Promise<boolean>;
  readonly signIn: (
    options: object
  ) => Promise<{ readonly idToken: string | null }>;
  readonly signOut: () => Promise<null>;
}

const APPLE = "ExpoAppleAuthentication";
const GOOGLE = "RNGoogleSignin";

const appleSheet = expo<ExpoAppleAuthentication>(APPLE);
const crypto = expo<ExpoCrypto>("ExpoCrypto");
const googleSheet = turbo<GoogleSignin>(GOOGLE);

const { googleIosClientId, googleWebClientId } = app.expo.extra;

/** A sheet that closed without a token was refused. */
const tokenOf = (module: string, token: string | null) =>
  token === null || token === ""
    ? Effect.fail(
        NativeError.make({ module, method: "signIn", cause: "no token" })
      )
    : Effect.succeed(token);

const appleAvailable = Effect.flatMap(Native.Device, ({ os }) =>
  os === "ios"
    ? Effect.orElseSucceed(
        appleSheet("isAvailable", (native) => native.isAvailableAsync()),
        () => false
      )
    : Effect.succeed(false)
);

const apple = Effect.gen(function* () {
  const nonce = yield* uuid;
  const hash = yield* crypto("digest", (native) =>
    native.digestStringAsync("SHA-256", nonce, { encoding: "hex" })
  );

  const { identityToken } = yield* appleSheet("signIn", (native) =>
    native.requestAsync({
      nonce: hash,
      requestedScopes: [1],
      requestedOperation: 1,
    })
  ).pipe(
    Effect.catchIf(
      (error) => codeOf(error) === "ERR_REQUEST_CANCELED",
      () => Effect.fail(SignInCancelled.make({}))
    )
  );

  return { token: yield* tokenOf(APPLE, identityToken), nonce };
});

/** Google's module forgets its settings at each launch. */
const configureGoogle = googleSheet("configure", (native) =>
  native.configure({
    iosClientId: googleIosClientId,
    webClientId: googleWebClientId,
  })
);

const google = Effect.gen(function* () {
  const { os } = yield* Native.Device;
  const cancelled = yield* googleSheet(
    "constants",
    (native) => native.getConstants().SIGN_IN_CANCELLED
  );

  yield* configureGoogle;

  if (os === "android") {
    yield* googleSheet("playServices", (native) =>
      native.playServicesAvailable(true)
    );
  }

  const { idToken } = yield* googleSheet("signIn", (native) =>
    native.signIn({})
  ).pipe(
    Effect.catchIf(
      (error) => codeOf(error) === cancelled,
      () => Effect.fail(SignInCancelled.make({}))
    )
  );

  return yield* tokenOf(GOOGLE, idToken);
});

export const layer = Layer.succeed(
  SignInSheets,
  SignInSheets.of({
    appleAvailable,
    apple,
    google,
    forgetGoogle: Effect.andThen(
      configureGoogle,
      googleSheet("signOut", (native) => native.signOut())
    ).pipe(Effect.ignore),
  })
);

/** What a test's sheets answer. */
export interface TestSheets {
  readonly apple?: AppleToken;
  readonly google?: string;
  /** Collects that Google was told to forget. */
  readonly told?: string[];
}

/** Answers with these, for a test. A sheet without an answer was closed. */
export const layerTest = ({
  apple: appleToken,
  google: googleAnswer,
  told = [],
}: TestSheets = {}): Layer.Layer<SignInSheets> =>
  Layer.succeed(
    SignInSheets,
    SignInSheets.of({
      appleAvailable: Effect.succeed(true),
      apple:
        appleToken === undefined
          ? Effect.fail(SignInCancelled.make({}))
          : Effect.succeed(appleToken),
      google:
        googleAnswer === undefined
          ? Effect.fail(SignInCancelled.make({}))
          : Effect.succeed(googleAnswer),
      forgetGoogle: Effect.sync(() => void told.push("forget Google")),
    })
  );
