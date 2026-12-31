// Puts on `globalThis` what native code and Effect expect there, and what
// React Native or `expo` would have installed. The entry imports it first.
// Recheck it at each Expo upgrade, against `setUpJsLogger.fx.ts` and
// `NativeModulesProxy.native.ts` in expo-modules-core.
import * as TurboModuleRegistry from "react-native/Libraries/TurboModule/TurboModuleRegistry";

import type { ExpoGlobal } from "./Expo.ts";

interface Random {
  readonly getRandomValues: (array: ArrayBufferView) => void;
  readonly randomUUID: () => string;
}

const globals = globalThis as {
  readonly expo?: ExpoGlobal;
  crypto?: unknown;
  ExpoModulesCore_CodedError?: unknown;
};

// Android: reading these constants also runs each module's `OnCreate`. Without
// it, secure storage, the camera and notifications reject every call.
TurboModuleRegistry.get<{ readonly getConstants?: () => object }>(
  "NativeUnimoduleProxy"
)?.getConstants?.();

if (globals.expo === undefined) {
  TurboModuleRegistry.get<{ readonly installModules: () => void }>(
    "ExpoModulesCore"
  )?.installModules();
}

// Android: Expo rejects a promise with this class. Without it, the first
// refusal from native kills the app.
globals.ExpoModulesCore_CodedError ??= class CodedError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
};

const random = (): Random => globals.expo?.modules["ExpoCrypto"] as Random;

// Hermes has no Web Crypto, and Effect's secure `Random` reads it.
globals.crypto ??= {
  getRandomValues: <A extends ArrayBufferView>(array: A): A => {
    random().getRandomValues(array);

    return array;
  },
  randomUUID: (): string => random().randomUUID(),
};
