import type { SpendPurpose } from '@gloups/domain/Ai/SpendLedger';
import * as Context from 'effect/Context';
import type * as Layer from 'effect/Layer';
import type { LanguageModel } from 'effect/ai';

export type Effort = 'high' | 'low' | 'medium';

/** Who answers, the model for words and the one for reading a photo, and how a call is made to them. */
export class Models extends Context.Service<
  Models,
  {
    /** As telemetry names it. */
    readonly provider: 'anthropic' | 'cloudflare';
    readonly photos: string;
    readonly words: string;
    readonly layer: (call: {
      readonly model: string;
      readonly effort: Effort;
      readonly purpose: SpendPurpose;
    }) => Layer.Layer<LanguageModel.LanguageModel>;
  }
>()('@gloups/ai/engine/models') {}
