import * as Domain from '@alchemy.run/domain';
import * as Schema from 'effect/Schema';

import { PersonId } from './Person.id.ts';

/** Whose data the request may touch. `Session` provides it; a policy provides its source's owner. */
export class CurrentPerson extends Domain.RequestContext<CurrentPerson>()(
  'Gloups/CurrentPerson',
  Schema.Struct({ personId: PersonId }),
) {}
