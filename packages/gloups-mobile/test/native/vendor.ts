import { createRequire, registerHooks } from "node:module";

// Runs a vendor's own JavaScript over fake native modules, and our Layers over
// the same ones, so a test can hold both to the same calls.
import * as Native from "@effect/ui-native/Native";
import * as Arr from "effect/Array";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Predicate from "effect/Predicate";
import * as Rec from "effect/Record";
import * as Str from "effect/String";

export type Call = readonly [name: string, ...values: unknown[]];

/**
 * What native has, by name: a constant or a class as it is, and a function for
 * a method, such as `ExpoHaptics.impactAsync`.
 */
export type Answers = Readonly<Record<string, unknown>>;

let os: "android" | "ios" = "ios";
let answers: Answers = {};
let calls: Call[] = [];

type Method = (...values: readonly unknown[]) => unknown;

/** Stands for a native class that no test makes. */
const Shared = Object;

/** What the libraries read as they load, whatever the test. */
const always: Answers = {
  "ExponentFileSystem.documentDirectory": "file:///documents",
  "ExponentFileSystem.cacheDirectory": "file:///cache",
  "ExponentFileSystem.bundleDirectory": "file:///bundle",
};

/** What the libraries call as they load, which no test asked for. */
const unasked: Readonly<Record<string, Method>> = {
  emit: () => {},
  install: () => {},
};

const CLASS = /^[A-Z]/u;

/** The names of what `recorded` made, which a call shows instead of them. */
const names = new WeakMap<object, string>();

/** What a call shows of a value: two callbacks are never the same function. */
const shown = (value: unknown): unknown => {
  if (Predicate.isFunction(value)) {
    return "a callback";
  }

  return Predicate.isObject(value) ? (names.get(value) ?? value) : value;
};

const record = (name: string, values: readonly unknown[]): void => {
  calls.push([name, ...Arr.map(values, shown)]);
};

/** A module that has every method: one with no answer answers nothing. */
const recorder = (module: string): object =>
  new Proxy(
    {},
    {
      get: (_, method) => {
        if (typeof method === "symbol" || method === "then") {
          return undefined;
        }

        const name = `${module}.${method}`;

        if (CLASS.test(method)) {
          return answers[name] ?? Shared;
        }

        if (typeof (answers[name] ?? always[name]) === "string") {
          return answers[name] ?? always[name];
        }

        // Asked again at each call: a library can keep a method it once read.
        return (...values: readonly unknown[]) => {
          const answer = answers[name] as Method | undefined;

          if (answer === undefined && method === "addListener") {
            record(name, values);

            return { remove: () => {} };
          }

          if (answer === undefined && method in unasked) {
            return unasked[method]?.(...values);
          }

          record(name, values);

          return answer === undefined ? Promise.resolve() : answer(...values);
        };
      },
    }
  );

const recorders = new Map<string, object>();

const moduleNamed = (name: string): object => {
  const known = recorders.get(name) ?? recorder(name);
  recorders.set(name, known);

  return known;
};

const every = new Proxy({} as Record<string, object>, {
  get: (_, name) => (typeof name === "string" ? moduleNamed(name) : undefined),
});

const Platform = {
  get OS() {
    return os;
  },
  select: (choices: Readonly<Record<string, unknown>>) =>
    choices[os] ?? choices["default"],
};

/** What the libraries import of `expo` and `react-native`. */
const HOSTS: Readonly<Record<string, Readonly<Record<string, unknown>>>> = {
  "await-lock": { default: Shared },
  expo: {
    CodedError: class CodedError extends Error {},
    NativeModule: Shared,
    PermissionStatus: { DENIED: "denied", GRANTED: "granted" },
    Platform,
    SharedObject: Shared,
    SharedRef: Shared,
    UnavailabilityError: class UnavailabilityError extends Error {},
    createPermissionHook: () => () => null,
    isRunningInExpoGo: () => false,
    requireNativeModule: moduleNamed,
    requireNativeView: () => Shared,
    requireOptionalNativeModule: moduleNamed,
    useReleasingSharedObject: () => null,
    uuid: { v4: () => "a-uuid" },
  },
  "react-native": {
    DeviceEventEmitter: { addListener: () => ({ remove: () => {} }) },
    Linking: {},
    NativeEventEmitter: class {
      addListener = () => ({ remove: () => {} });
    },
    NativeModules: { RNPurchases: moduleNamed("RNPurchases") },
    Platform,
    StyleSheet: { create: (styles: unknown) => styles },
    TurboModuleRegistry: { get: moduleNamed, getEnforcing: moduleNamed },
    View: Shared,
    processColor: (color: unknown) => color,
  },
};

const HOST_OF: Readonly<Record<string, string>> = {
  "await-lock": "await-lock",
  expo: "expo",
  "expo-modules-core": "expo",
  "react-native": "react-native",
  "react-native/Libraries/NativeComponent/NativeComponentRegistry":
    "react-native",
};

const modules = createRequire(
  new URL("../../../../node_modules/", import.meta.url)
);

Object.assign(globalThis, {
  __DEV__: false,
  expo: { modules: every },
  // A library refuses a Nitro of another version than its own.
  NitroModulesProxy: {
    version: modules("./react-native-nitro-modules/package.json").version,
    createHybridObject: moduleNamed,
  },
  vendorHosts: HOSTS,
});

registerHooks({
  resolve: (specifier, context, next) => {
    const host = HOST_OF[specifier];

    if (host !== undefined) {
      return { shortCircuit: true, url: `vendor-host:${host}` };
    }

    const from = context.parentURL ?? "";

    // Metro finds these without their extension, and their `.native` first.
    if (
      Str.startsWith(specifier, ".") &&
      Str.includes(from, "/node_modules/")
    ) {
      for (const extension of [".native.js", ".js", "/index.js"]) {
        try {
          return next(`${specifier}${extension}`, context);
        } catch {
          // The next one, or the name as it is.
        }
      }
    }

    return next(specifier, context);
  },
  load: (url, context, next) => {
    const name = Str.replace(url, "vendor-host:", "");
    const host = HOSTS[name];

    return host === undefined
      ? next(url, context)
      : {
          format: "module",
          shortCircuit: true,
          source: Arr.join(
            Arr.map(
              Rec.keys(host),
              (key) =>
                `${key === "default" ? "export default" : `export const ${key} =`} globalThis.vendorHosts["${name}"].${key};`
            ),
            "\n"
          ),
        };
  },
});

/** A vendor's file, by its path in `node_modules`, on the phone set before. */
export const vendor = <Module>(path: string): Module =>
  modules(`./${path}`) as Module;

/** The phone a test plays on, and what its native modules have. */
export const phone = (next: {
  readonly os: "android" | "ios";
  readonly has?: Answers;
}) => {
  ({ os } = next);
  answers = next.has ?? {};
  calls = [];
};

/** What `run` asked of native. */
export const callsOf = Effect.fnUntraced(function* <E, R>(
  run: Effect.Effect<unknown, E, R>
) {
  calls = [];
  yield* run;

  return calls;
});

/** The class `native`, whose instances' methods are recorded as calls too. */
export const recorded = <Class extends new (...given: never[]) => object>({
  name,
  native,
}: {
  readonly name: string;
  readonly native: Class;
}): Class =>
  new Proxy(native, {
    construct: (target, given) => {
      record(`new ${name}`, given);

      const instance = new Proxy(Reflect.construct(target, given) as object, {
        get: (own, method) => {
          const value: unknown = Reflect.get(own, method);

          return typeof value === "function"
            ? (...values: readonly unknown[]) => {
                record(`${name}.${String(method)}`, values);

                return (value as Method).apply(own, [...values]);
              }
            : value;
        },
      });
      names.set(instance, name);

      return instance;
    },
  });

/** A time of the phone's own clock, in December 2026. */
export const phoneTime = (time: {
  readonly day: number;
  readonly hour?: number;
  readonly minute?: number;
}): Date =>
  DateTime.toDateUtc(
    DateTime.makeZonedUnsafe(
      { year: 2026, month: 12, ...time },
      { adjustForTimeZone: true, timeZone: DateTime.zoneMakeLocal() }
    )
  );

/** The device our Layers find their modules on. */
export const device = Layer.succeed(Native.Device, {
  get os() {
    return os;
  },
  on: () => () => {},
  module: moduleNamed,
  blur: () => {},
  color: (color) => color,
});
