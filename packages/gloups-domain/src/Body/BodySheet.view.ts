import * as Domain from '@alchemy.run/domain';

import { NotYours } from '../NotYours.rejection.ts';
import { isPersonId, ownedView } from '../owned.ts';
import { Session } from '../Session.middleware.ts';
import { Body } from './Body.aggregate.ts';
import { BodyState, foldBody, unknownBody } from './Body.state.ts';

/** A body as its owner reads it. */
export class BodySheet extends Domain.View('BodySheet', {
  from: [Body],
  key: Body,
  middleware: [Session],
  rejects: [NotYours],
  state: BodyState,
  initial: unknownBody,
  evolve: foldBody,
}) {}

export const BodySheetLive = BodySheet.toLayer(ownedView(isPersonId));
