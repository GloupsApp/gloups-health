import * as Domain from '@alchemy.run/domain';
import * as Schema from 'effect/Schema';

import { PersonId } from './Person.id.ts';

/** Who has an account and how they sign in. The sign-in library owns it. */
export const AccountDirectory = Domain.ExternalSystem(
  'AccountDirectory',
  {
    /** The address they sign in with, null once the account is gone. */
    email: { args: { person: PersonId }, success: Schema.NullOr(Schema.String) },
    /** `credential` for a password, or the provider's name. */
    signInWays: { args: { person: PersonId }, success: Schema.Array(Schema.String) },
    exists: { args: { person: PersonId }, success: Schema.Boolean },
    /**
     * Ends every session, sign-in method and connected agent: from here on
     * nobody signs in as them. An account already gone is the outcome wanted.
     */
    remove: { args: { person: PersonId } },
  },
  { description: 'The accounts, their sign-in methods and their sessions.' },
);
