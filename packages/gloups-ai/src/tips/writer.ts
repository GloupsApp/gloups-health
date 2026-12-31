import { TipAnswer } from '@gloups/domain/Ai/TipAnswer';
import { TipWriter } from '@gloups/domain/Ai/TipWriter';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { answerTo } from '../engine/ask.ts';
import { capturedEngine } from '../engine/capture.ts';
import { TIPS_SYSTEM_PROMPT, tipsMessage } from './prompt.ts';

export const TipWriterLive = Layer.effect(
  TipWriter,
  Effect.gen(function* () {
    const engine = yield* capturedEngine;
    return {
      write: (brief) =>
        answerTo({
          answer: TipAnswer,
          caller: brief,
          effort: 'medium',
          purpose: 'tips',
          system: TIPS_SYSTEM_PROMPT,
          text: tipsMessage(brief),
        }).pipe(
          Effect.map(({ value }) => value.tips),
          Effect.orElseSucceed(() => []),
          Effect.provideContext(engine),
        ),
    };
  }),
);
