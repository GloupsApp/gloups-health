import { type BaseRuntimeContext, RuntimeContext } from 'alchemy/RuntimeContext';
import { Effect } from 'effect';

// RuntimeContext is a phantom guard for Worker bindings; WorkerEnvironment holds the live env.
const runtimeContext = {} as BaseRuntimeContext;

/** Provides the phantom Worker runtime context required by Alchemy Cloudflare binding clients. */
export function withWorkerRuntime<A, E, R>(effect: Effect.Effect<A, E, R>) {
  return Effect.provideService(effect, RuntimeContext, runtimeContext);
}
