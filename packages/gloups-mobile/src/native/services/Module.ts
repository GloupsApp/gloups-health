import * as Native from "@effect/ui-native/Native";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import { call } from "../Expo.ts";

/** Native refused a call, or this build has no such module. */
export class NativeError extends Schema.TaggedError<
  NativeError,
  { readonly brand: unique symbol }
>()("NativeError", {
  module: Schema.String,
  method: Schema.String,
  /** What native answered. It can quote the call, so never log it. */
  cause: Schema.Defect(),
}) {}

/** What native gives a rejection's reason as, when it has one. */
export const codeOf = ({ cause }: NativeError): string | null => {
  const code = (cause as { readonly code?: unknown } | null | undefined)?.code;

  return code === undefined || code === null ? null : `${code as string}`;
};

/** The calls of one module: `method` names the call in its error. */
export type Calls<Module> = <A>(
  method: string,
  use: (module: Module) => A | Promise<A>
) => Effect.Effect<A, NativeError>;

/** Calls the Expo module `name`. */
export const expo =
  <Module>(name: string): Calls<Module> =>
  (method, use) =>
    Effect.mapError(call(name, method, use), ({ cause }) =>
      NativeError.make({ module: name, method, cause })
    );

/** Calls the module `name` of a library that is not Expo's. */
export const turbo =
  <Module>(name: string): Calls<Module> =>
  (method, use) =>
    Effect.flatMap(Native.Device, (device) => {
      const found = device.module(name) as Module | null | undefined;

      return found === undefined || found === null
        ? Effect.fail(
            NativeError.make({
              module: name,
              method,
              cause: "not in this build",
            })
          )
        : Effect.tryPromise({
            try: () => Promise.resolve(use(found)),
            catch: (cause) => NativeError.make({ module: name, method, cause }),
          });
    });

const crypto = expo<{ readonly randomUUID: () => string }>("ExpoCrypto");

/** A name nothing else on the phone has. */
export const uuid = crypto("randomUUID", (native) => native.randomUUID());
