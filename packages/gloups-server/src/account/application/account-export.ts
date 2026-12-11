import { Context, type Effect } from 'effect';
import type { AccountGone } from '../domain/errors';

/** A copy of everything kept: the fields below name the file, and the rest is the person's. */
export interface AccountExportData {
  readonly exportedAt: Date;
  readonly profile: { readonly timeZone: string } | null;
}

export class AccountExport extends Context.Service<
  AccountExport,
  { read(userId: string): Effect.Effect<AccountExportData, AccountGone> }
>()('@gloups/server/account/application/account-export/AccountExport') {}
