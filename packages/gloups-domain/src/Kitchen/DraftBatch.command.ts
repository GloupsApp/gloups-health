import * as Domain from '@alchemy.run/domain';
import * as Schema from 'effect/Schema';

import { PersonId } from '../Person.id.ts';
import { CookingSession, Dishes, SessionRequest } from './CookingSession.ts';

/** A session was written, whole or with one dish anew. Nothing is planned yet: the person sees it first. */
export class BatchDrafted extends Domain.Event('BatchDrafted', { batch: CookingSession }) {}

/** Proposes a session, in the place of any proposal before it. Only the server sends it. */
export class DraftBatch extends Domain.Command('DraftBatch', {
  input: { person: PersonId, batchId: Schema.String, request: SessionRequest, minutes: Schema.Int, plan: Dishes },
  events: [BatchDrafted],
}) {}
