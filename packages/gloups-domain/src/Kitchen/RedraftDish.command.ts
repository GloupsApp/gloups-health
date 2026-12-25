import * as Domain from '@alchemy.run/domain';
import * as Schema from 'effect/Schema';

import { PersonId } from '../Person.id.ts';
import { Dishes } from './CookingSession.ts';
import { BatchDrafted } from './DraftBatch.command.ts';

/**
 * Puts another dish in the place of one of a proposal. It records nothing once
 * the proposal is gone, or was said yes to. Only the server sends it.
 */
export class RedraftDish extends Domain.Command('RedraftDish', {
  input: {
    person: PersonId,
    batchId: Schema.String,
    /** The place of the dish it replaces. */
    index: Schema.Int,
    /** A plan of one dish. */
    dish: Dishes,
    /** The run that wrote it. */
    writtenBy: Schema.String,
  },
  events: [BatchDrafted],
}) {}
