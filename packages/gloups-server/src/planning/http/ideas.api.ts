import { Schema } from 'effect';
import { HttpApiEndpoint, HttpApiGroup } from 'effect/http-api';
import { isoDateSchema, mealTypeSchema } from '@gloups/contracts';
import { Authenticated } from '../../http/middleware';
import { fromZod } from '../../http/zod-bridge';

const Ask = Schema.Struct({ date: fromZod(isoDateSchema), mealType: fromZod(mealTypeSchema) });

export const ideasApi = HttpApiGroup.make('ideas')
  .add(HttpApiEndpoint.post('ask', '/ideas', { payload: Ask }))
  .middleware(Authenticated);
