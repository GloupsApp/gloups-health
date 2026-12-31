import * as Effect from "effect/Effect";

/**
 * The body of a `Command.Service` that asks for services, for its `toLayer`:
 * they are taken when the Layer is built.
 */
export const overServices = <Args, A, E, R>(
  body: (args: Args) => Effect.Effect<A, E, R>
) =>
  Effect.map(
    Effect.context<R>(),
    (services) => (args: Args) => Effect.provideContext(body(args), services)
  );
