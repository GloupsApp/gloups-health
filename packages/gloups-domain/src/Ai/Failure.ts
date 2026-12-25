import * as Schema from 'effect/Schema';

/** Why no answer came, as a run keeps it and a screen reads it. */
export const AiCode = Schema.Literals([
  /** The provider asks to slow down, or the credit is spent. */
  'ai_rate_limited',
  /** The free allowance is used up. Some can be back at any moment, all of it about a day after the last use. */
  'ai_used_up',
  'ai_credential_invalid',
  /** The provider is down, or out of reach. */
  'ai_overloaded',
  'ai_failed',
  /** Two answers in a row were not what was asked for. */
  'ai_unreadable',
]);
export type AiCode = typeof AiCode.Type;

/** Whether the model answered, and was paid, though nobody could use it. */
export function wasAnswered(code: AiCode): boolean {
  return code === 'ai_unreadable';
}

/** No cause travels with it: a provider's own words can quote the prompt. */
export class AiFailure extends Schema.TaggedError<AiFailure, { readonly brand: unique symbol }>()('AiFailure', {
  code: AiCode,
}) {}
