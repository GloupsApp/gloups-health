import * as Layer from 'effect/Layer';

import { CoachVoiceLive } from './coach/voice.ts';
import { MacroWriterLive } from './macros/writer.ts';
import { MealReaderLive } from './meals/reader.ts';
import { PlanWriterLive } from './plans/writer.ts';
import { TipWriterLive } from './tips/writer.ts';

/** Every port, answered by a model: whoever gives `Models` says which. */
export const ports = Layer.mergeAll(CoachVoiceLive, MacroWriterLive, MealReaderLive, PlanWriterLive, TipWriterLive);
