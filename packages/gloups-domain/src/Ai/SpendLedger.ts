import * as Context from 'effect/Context';
import type * as Effect from 'effect/Effect';
import * as Schema from 'effect/Schema';

import type { PersonId } from '../Person.id.ts';

/** What the model is asked for, as spending is counted. */
export const SpendPurpose = Schema.Literals([
  'text',
  'photo',
  'correction',
  'coach',
  'tips',
  'ideas',
  'week',
  'batch',
  'batch-swap',
  'macros',
]);
export type SpendPurpose = typeof SpendPurpose.Type;

/** What one call used, whether it answered or not. */
export interface Spend {
  /** Null when the call is nobody's. The ledger sets it to null when the account is erased. */
  readonly person: PersonId | null;
  readonly purpose: SpendPurpose;
  readonly model: string;
  /** Everything read, the cached tokens included. */
  readonly inputTokens: number;
  readonly outputTokens: number;
  /** Read back from the provider's cache. */
  readonly cachedTokens: number;
  readonly cacheWriteTokens: number;
  readonly costUsd: number;
  readonly durationMs: number;
}

export class SpendLedger extends Context.Service<
  SpendLedger,
  {
    /** Never fails: a row that cannot be written must not cost the person their answer. */
    record(spend: Spend): Effect.Effect<void>;
  }
>()('@gloups/domain/Ai/SpendLedger') {}
