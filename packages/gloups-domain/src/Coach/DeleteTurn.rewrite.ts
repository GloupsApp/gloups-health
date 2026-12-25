import * as Domain from '@alchemy.run/domain';

import { CoachTurn } from './CoachTurn.aggregate.ts';

/** A turn is forgotten whole: what was asked, what was answered, and every view of it. */
export class DeleteTurn extends Domain.Rewrite('DeleteTurn', { of: CoachTurn, delete: true }) {}
