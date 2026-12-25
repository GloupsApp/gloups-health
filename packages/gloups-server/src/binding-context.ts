import { RuntimeContext } from 'alchemy';
import { Layer } from 'effect';

/**
 * What the calls of a binding ask for, in their types alone. Whoever hosts one
 * keeps this and provides it to each call, so that its own callers need nothing.
 */
export const bindingContext = Layer.build(RuntimeContext.phantom);
