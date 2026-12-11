import { Context, type Effect } from 'effect';
import type { UserId } from '../../shared/domain/user-id';

/** What a person holds outside the database. */
export class AccountFiles extends Context.Service<
  AccountFiles,
  {
    removeAll(userId: UserId): Effect.Effect<void>;
  }
>()('@gloups/server/account/application/account-files/AccountFiles') {}
