import * as Domain from '@alchemy.run/domain';

import { NotYours } from '../NotYours.rejection.ts';
import { isPersonId, ownedView } from '../owned.ts';
import { Session } from '../Session.middleware.ts';
import { Account } from './Account.aggregate.ts';
import { AccountState, foldAccount, newAccount } from './Account.state.ts';

/** An account as its owner reads it. */
export class Me extends Domain.View('Me', {
  from: [Account],
  key: Account,
  middleware: [Session],
  rejects: [NotYours],
  state: AccountState,
  initial: newAccount,
  evolve: foldAccount,
}) {}

export const MeLive = Me.toLayer(ownedView(isPersonId));
