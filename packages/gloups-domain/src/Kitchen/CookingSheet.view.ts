import * as Domain from '@alchemy.run/domain';

import { NotYours } from '../NotYours.rejection.ts';
import { isPersonId, ownedView } from '../owned.ts';
import { Session } from '../Session.middleware.ts';
import { Cooking } from './Cooking.aggregate.ts';
import { CookingState, foldCooking, nothingCooking } from './Cooking.state.ts';

/** The cooking sessions as their owner reads them, with `draftAt` and `currentAt`. */
export class CookingSheet extends Domain.View('CookingSheet', {
  from: [Cooking],
  key: Cooking,
  middleware: [Session],
  rejects: [NotYours],
  state: CookingState,
  initial: nothingCooking,
  evolve: foldCooking,
}) {}

export const CookingSheetLive = CookingSheet.toLayer(ownedView(isPersonId));
