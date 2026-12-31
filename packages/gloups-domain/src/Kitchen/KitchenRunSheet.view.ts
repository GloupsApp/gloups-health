import * as Domain from '@alchemy.run/domain';

import { NotYours } from '../NotYours.rejection.ts';
import { ownedView } from '../owned.ts';
import { Session } from '../Session.middleware.ts';
import { KitchenRun } from './KitchenRun.aggregate.ts';
import { isKitchenRunId } from './KitchenRun.id.ts';
import { foldRun, RunState, unasked } from './KitchenRun.state.ts';

/** The meals asked for, as they are written. */
export class KitchenRunSheet extends Domain.View('KitchenRunSheet', {
  from: [KitchenRun],
  key: KitchenRun,
  middleware: [Session],
  rejects: [NotYours],
  state: RunState,
  initial: unasked,
  evolve: foldRun,
}) {}

export const KitchenRunSheetLive = KitchenRunSheet.toLayer(ownedView(isKitchenRunId));
