// The one way into Expo modules: the object their native runtime installs.
// Importing `expo` or a vendor's package would bring React into the bundle.
import * as Native from "@effect/ui-native/Native";
import type { NativeNode } from "@effect/ui-native/NativeHost";
import * as Effect from "effect/Effect";
import * as Str from "effect/String";

export interface ExpoGlobal {
  readonly modules: Readonly<Record<string, unknown>>;
  /** Set in an app that hosts several Expo runtimes. */
  readonly __expo_app_identifier__?: string;
}

const expo = (): ExpoGlobal | undefined =>
  (globalThis as { readonly expo?: ExpoGlobal }).expo;

/** The Expo module `name`, or a `DeviceError` when this build has none. */
export const expoModule = <Module>(
  name: string
): Effect.Effect<Module, Native.DeviceError> =>
  Effect.suspend(() => {
    const found = expo()?.modules[name];

    return found === undefined || found === null
      ? Effect.fail(
          new Native.DeviceError({
            module: name,
            method: "",
            cause: "not in this build",
          })
        )
      : Effect.succeed(found as Module);
  });

/** Calls the Expo module `name`; `method` names the call in its error. */
export const call = <Module, A>(
  name: string,
  method: string,
  use: (module: Module) => A | Promise<A>
): Effect.Effect<A, Native.DeviceError> =>
  Effect.flatMap(expoModule<Module>(name), (module) =>
    Effect.tryPromise({
      try: () => Promise.resolve(use(module)),
      catch: (cause) => new Native.DeviceError({ module: name, method, cause }),
    })
  );

/** The name an Expo view is registered under: `Module` or `Module_View`. */
const viewName = (view: string): string => {
  const app = expo()?.["__expo_app_identifier__"] ?? "";

  return `ViewManagerAdapter_${view}${app === "" ? "" : `_${app}`}`;
};

/**
 * An element of the Expo view `view`: a module's name, or `Module_View` when
 * the view has a name of its own.
 */
export const expoView = <Props extends object, Events extends object = object>(
  view: string
): (<Msg>(
  h: Native.H<Msg>
) => Native.ViewElement<
  Msg,
  never,
  Native.ViewEvents & Events,
  string,
  Native.ViewProps & Props
>) => {
  const element = Native.defineView(
    () =>
      new Native.ViewElement<
        never,
        never,
        Native.ViewEvents & Events,
        string,
        Native.ViewProps & Props
      >(`expo:${view}`),
    // Read when it renders: iOS sets the app's identifier after this file runs.
    { viewName: () => viewName(view) }
  );

  return () => element;
};

interface ViewModule {
  readonly ViewPrototypes: Readonly<
    Record<string, Readonly<Record<string, (...args: never[]) => unknown>>>
  >;
}

/** Calls `method` of a mounted Expo view, such as a camera's `takePicture`. */
export const callView = <A>(
  view: string,
  method: string,
  node: NativeNode,
  ...args: readonly unknown[]
): Effect.Effect<A, Native.DeviceError> =>
  call<ViewModule, A>(
    Str.split(view, "_")[0],
    method,
    ({ ViewPrototypes }) =>
      Reflect.apply(
        ViewPrototypes[view]?.[method] as () => unknown,
        { nativeTag: node.tag },
        args
      ) as Promise<A>
  );
