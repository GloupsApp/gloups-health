import {
  GoogleSignin,
  isErrorWithCode,
  isSuccessResponse,
  statusCodes,
} from "@react-native-google-signin/google-signin";
import * as AppleAuthentication from "expo-apple-authentication";
import Constants from "expo-constants";
import * as Crypto from "expo-crypto";
import { Platform } from "react-native";

import { SignInError, signInWithIdToken } from "./auth";

/** The person closed the sheet: nothing to tell them. */
export class SignInCancelledError extends Error {
  constructor() {
    super("cancelled");
    this.name = "SignInCancelledError";
  }
}

/** Sign in with Apple is offered where Apple's own sheet exists. */
export const appleSignInAvailable = async (): Promise<boolean> =>
  Platform.OS === "ios" && (await AppleAuthentication.isAvailableAsync());

/**
 * Apple's sheet, asking for the address only. Apple signs the nonce's hash
 * into its token; the server gets the nonce itself and checks the two match,
 * so a token caught on its way cannot be played again.
 */
export const signInWithApple = async (): Promise<void> => {
  const nonce = Crypto.randomUUID();
  let credential: AppleAuthentication.AppleAuthenticationCredential;

  try {
    credential = await AppleAuthentication.signInAsync({
      nonce: await Crypto.digestStringAsync(
        Crypto.CryptoDigestAlgorithm.SHA256,
        nonce
      ),
      requestedScopes: [AppleAuthentication.AppleAuthenticationScope.EMAIL],
    });
  } catch (error) {
    if (isErrorWithCode(error) && error.code === "ERR_REQUEST_CANCELED") {
      throw new SignInCancelledError();
    }

    throw new SignInError("refused");
  }

  if (!credential.identityToken) {
    throw new SignInError("refused");
  }

  await signInWithIdToken("apple", credential.identityToken, nonce);
};

let googleReady = false;

const configureGoogle = (): void => {
  if (googleReady) {
    return;
  }

  // The app config's `extra` holds any value; the app config sets both as text.
  const extra = Constants.expoConfig?.extra ?? {};
  const iosClientId: string | undefined = extra.googleIosClientId;
  const webClientId: string | undefined = extra.googleWebClientId;

  GoogleSignin.configure({ iosClientId, webClientId });
  googleReady = true;
};

/** Google's sheet. Its token names the person; the server checks it was made for Gloups. */
export const signInWithGoogle = async (): Promise<void> => {
  configureGoogle();
  let token: string | null;

  try {
    if (Platform.OS === "android") {
      await GoogleSignin.hasPlayServices({
        showPlayServicesUpdateDialog: true,
      });
    }

    const response = await GoogleSignin.signIn();

    if (!isSuccessResponse(response)) {
      throw new SignInCancelledError();
    }

    token = response.data.idToken;
  } catch (error) {
    if (error instanceof SignInCancelledError) {
      throw error;
    }

    if (
      isErrorWithCode(error) &&
      error.code === statusCodes.SIGN_IN_CANCELLED
    ) {
      throw new SignInCancelledError();
    }

    throw new SignInError("refused");
  }

  if (!token) {
    throw new SignInError("refused");
  }

  await signInWithIdToken("google", token);
};

/** Google remembers the account it last handed out; signing out of Gloups forgets that too. */
export const forgetGoogleAccount = async (): Promise<void> => {
  if (!googleReady) {
    return;
  }

  await GoogleSignin.signOut().catch(() => {
    // Gloups is signed out either way; Google simply remembers the account.
  });
};
