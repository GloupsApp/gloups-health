import * as Domain from '@alchemy.run/domain';

import { NotYours } from '../NotYours.rejection.ts';
import { PersonId } from '../Person.id.ts';
import { Session } from '../Session.middleware.ts';
import { Throttle } from '../Throttle.middleware.ts';

/** Every verdict given so far was read. */
export class ReviewAcknowledged extends Domain.Event('ReviewAcknowledged', {}) {}

export class AcknowledgeReview extends Domain.Command('AcknowledgeReview', {
  middleware: [Session, Throttle],
  input: { person: PersonId },
  events: [ReviewAcknowledged],
  rejects: [NotYours],
}) {}
