import * as Native from "@effect/ui-native/Native";

import type { ExpoGlobal } from "./Expo.ts";

/**
 * The Expo module `name`, if this build has it: a view cannot run an Effect
 * to choose what it draws.
 */
export const installed = <Module>(name: string): Module | undefined => {
  const { expo } = globalThis as { readonly expo?: ExpoGlobal };

  return (expo?.modules[name] ?? undefined) as Module | undefined;
};

/**
 * Defines a library's native view, and gives its builder. `Events` and `Props`
 * are what the view adds to those of a plain one.
 */
export const nativeView =
  <Events extends object = object, Props extends object = object>() =>
  <const Tag extends string>(
    tag: Tag,
    kind: Native.ViewKind
  ): (<Msg>(
    h: Native.H<Msg>
  ) => Native.ViewElement<
    Msg,
    never,
    Native.ViewEvents & Events,
    Tag,
    Native.ViewProps & Props
  >) => {
    const element = Native.defineView(
      () =>
        new Native.ViewElement<
          never,
          never,
          Native.ViewEvents & Events,
          Tag,
          Native.ViewProps & Props
        >(tag),
      kind
    );

    return () => element;
  };
