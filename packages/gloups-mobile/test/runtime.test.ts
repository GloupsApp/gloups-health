import { afterEach, beforeEach, expect, it, vi } from "@effect/vitest";
import { randomBytesUnsafe } from "effect/crypto/SecureRandom";
import * as Effect from "effect/Effect";

const native = {
  calls: [] as string[],
  modules: {} as Record<string, object>,
};

const cryptoModule = {
  getRandomValues: (array: Uint8Array) => {
    array.fill(7);
  },
  randomUUID: () => "00000000-0000-4000-8000-000000000000",
};

const boot = Effect.promise(() => import("../src/native/runtime.ts"));

beforeEach(() => {
  vi.resetModules();
  native.calls = [];
  native.modules = {};
  // React Native reads its modules through this function.
  vi.stubGlobal(
    "__turboModuleProxy",
    (name: string) => native.modules[name] ?? null
  );
  // What Hermes starts with.
  vi.stubGlobal("crypto", undefined);
  vi.stubGlobal("ExpoModulesCore_CodedError", undefined);
  vi.stubGlobal("expo", undefined);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

it.effect(
  "Android: reads Expo's constants first, so each module's OnCreate runs",
  () =>
    Effect.gen(function* () {
      native.modules = {
        NativeUnimoduleProxy: {
          getConstants: () => {
            native.calls.push("getConstants");

            return {};
          },
        },
        ExpoModulesCore: {
          installModules: () => {
            native.calls.push("installModules");
            vi.stubGlobal("expo", { modules: { ExpoCrypto: cryptoModule } });
          },
        },
      };

      yield* boot;

      expect(native.calls).toStrictEqual(["getConstants", "installModules"]);
      expect(randomBytesUnsafe(2)).toStrictEqual(new Uint8Array([7, 7]));
    })
);

it.effect("iOS: leaves alone the modules native already installed", () =>
  Effect.gen(function* () {
    vi.stubGlobal("expo", { modules: { ExpoCrypto: cryptoModule } });
    native.modules = {
      ExpoModulesCore: {
        installModules: () => {
          native.calls.push("installModules");
        },
      },
    };

    yield* boot;

    expect(native.calls).toStrictEqual([]);
  })
);

it.effect("gives native the class it rejects promises with", () =>
  Effect.gen(function* () {
    yield* boot;

    const { ExpoModulesCore_CodedError: CodedError } =
      globalThis as unknown as {
        ExpoModulesCore_CodedError: new (
          code: string,
          message: string
        ) => Error;
      };

    expect(new CodedError("ERR_CAMERA", "refused")).toMatchObject({
      code: "ERR_CAMERA",
      message: "refused",
    });
  })
);

it.effect("fills and returns the array it is given, as Web Crypto does", () =>
  Effect.gen(function* () {
    vi.stubGlobal("expo", { modules: { ExpoCrypto: cryptoModule } });

    yield* boot;

    const array = new Uint8Array(2);

    expect(crypto.getRandomValues(array)).toBe(array);
    expect(array).toStrictEqual(new Uint8Array([7, 7]));
  })
);

it.effect("gives a library that reads Web Crypto Expo's UUIDs", () =>
  Effect.gen(function* () {
    vi.stubGlobal("expo", { modules: { ExpoCrypto: cryptoModule } });

    yield* boot;

    const { crypto: installed } = globalThis as unknown as {
      crypto: typeof cryptoModule;
    };

    expect(installed.randomUUID()).toBe(cryptoModule.randomUUID());
  })
);

it.effect("keeps the Web Crypto of a runtime that has one", () =>
  Effect.gen(function* () {
    const theirs = { randomUUID: () => "theirs" };
    vi.stubGlobal("crypto", theirs);

    yield* boot;

    expect(globalThis.crypto).toBe(theirs);
  })
);
