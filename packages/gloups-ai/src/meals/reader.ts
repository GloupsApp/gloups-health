import { EstimateCache } from '@gloups/domain/Ai/EstimateCache';
import { Estimation, type EstimationItem } from '@gloups/domain/Ai/Estimation';
import {
  type CorrectionRequest,
  MealReader,
  type PhotoRequest,
  type TextRequest,
} from '@gloups/domain/Ai/MealReader';
import type { Written } from '@gloups/domain/Ai/Written';
import { localHour } from '@gloups/domain/rules/calendar';
import type { Language } from '@gloups/domain/rules/language';
import type { Serving } from '@gloups/domain/rules/meal';
import * as Arr from 'effect/Array';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';
import * as Stream from 'effect/Stream';
import { Digest } from 'effect/crypto';

import { answerTo, ask, type Question } from '../engine/ask.ts';
import { capturedEngine } from '../engine/capture.ts';
import { cacheKey } from './cache-key.ts';
import { localMoment } from './clock.ts';
import { CORRECTION_SYSTEM_PROMPT, correctionMessage } from './correction-prompt.ts';
import { foodTable, ground, groundItem } from './food-table.ts';
import { PHOTO_SYSTEM_PROMPT, photoMessage } from './photo-prompt.ts';
import { ESTIMATION_SYSTEM_PROMPT, estimationMessage } from './prompt.ts';
import { textAbout, usualText } from './record.ts';
import { PhotoEstimation, PhotoItem } from './shape.ts';

type Asked = Pick<Question<unknown>, 'caller' | 'image' | 'purpose' | 'system' | 'text'>;

/** Every plate is estimated the same way, but a photo, which is new. */
const estimated = (asked: Asked) =>
  answerTo({ ...asked, answer: Estimation, effort: 'medium', tools: [foodTable(asked.caller.language)] }).pipe(
    Effect.map(({ model, value }) => ({ estimation: ground(value, asked.caller.language), model })),
  );

const described = (request: TextRequest) =>
  estimated({
    caller: request,
    purpose: 'text',
    system: ESTIMATION_SYSTEM_PROMPT,
    text: estimationMessage({
      eatenAt: localMoment(request.eatenAt, request.record.timeZone),
      personal: textAbout(request),
      text: request.text,
    }),
  });

const corrected = (request: CorrectionRequest) =>
  estimated({
    caller: request,
    image: request.image === undefined ? undefined : { data: request.image, mediaType: 'image/jpeg' },
    purpose: 'correction',
    system: CORRECTION_SYSTEM_PROMPT,
    text: correctionMessage({
      correction: request.correction,
      eatenAt: localMoment(request.eatenAt, request.timeZone),
      photo: request.image !== undefined,
      previous: request.previous,
    }),
  });

const groundedIn =
  (language: Language) =>
  (written: Written<PhotoItem, PhotoEstimation>): Written<EstimationItem, Estimation> => {
  switch (written._tag) {
    case 'Part':
      return { ...written, part: groundItem(written.part, language) };
    case 'Done':
      return { ...written, value: ground(written.value, language) };
    case 'Restarted':
      return written;
  }
}

const photographed = (request: PhotoRequest) =>
  ask({
    answer: PhotoEstimation,
    caller: request,
    effort: 'medium',
    image: { data: request.image, mediaType: request.mediaType },
    parts: { key: 'items', item: PhotoItem },
    purpose: 'photo',
    system: PHOTO_SYSTEM_PROMPT,
    text: photoMessage({
      depth: request.depth,
      eatenAt: localMoment(request.eatenAt, request.record.timeZone),
      note: request.note,
      personal: usualText(request.record),
    }),
    tools: [foodTable(request.language)],
  }).pipe(Stream.map(groundedIn(request.language)));

/** A food to add to a meal: its confidence and what else it could be are left behind. */
const servingOf = ({ hidden, name, ...item }: EstimationItem): Serving => ({
  name,
  hidden,
  portion: {
    quantity: item.quantity,
    unit: item.unit,
    grams: item.grams,
    kcal: item.kcal,
    proteinG: item.proteinG,
    carbG: item.carbG,
    fatG: item.fatG,
    fiberG: item.fiberG,
    alcoholG: item.alcoholG,
  },
});

const keyOf = (request: TextRequest) =>
  cacheKey({
    hour: localHour(request.eatenAt, request.record.timeZone),
    language: request.language,
    personal: textAbout(request),
    text: request.text,
  });

/** Reads plates by asking the model, and remembers what a sentence was read as. */
export const MealReaderLive = Layer.effect(
  MealReader,
  Effect.gen(function* () {
    const cache = yield* EstimateCache;
    const engine = yield* capturedEngine;
    const digest = yield* Digest.Digest;
    const context = Context.add(engine, Digest.Digest, digest);

    return MealReader.of({
      remembered: (request) => keyOf(request).pipe(Effect.flatMap((key) => cache.read(key)), Effect.provideContext(context)),
      text: (request) =>
        described(request).pipe(
          Effect.tap((answer) =>
            answer.estimation.notFood
              ? Effect.void
              : Effect.flatMap(keyOf(request), (key) => cache.write(key, answer)),
          ),
          Effect.provideContext(context),
        ),
      photo: (request) => Stream.provideContext(photographed(request), context),
      // The prompt for a meal does the job: "un naan et un lassi" may well come
      // back as two lines, which is what was asked.
      foods: (request) =>
        described(request).pipe(
          Effect.map(({ estimation }) =>
            estimation.notFood ? Option.none() : Option.some(Arr.map(estimation.items, servingOf)),
          ),
          Effect.provideContext(context),
        ),
      correction: (request) => corrected(request).pipe(Effect.provideContext(context)),
    });
  }),
).pipe(Layer.provide(Digest.layerWebCrypto));
