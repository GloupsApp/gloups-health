import * as Domain from '@alchemy.run/domain';
import * as Schema from 'effect/Schema';

import { PersonId } from './Person.id.ts';

/** The photos of meals. A key starts with the id of the person it belongs to. */
export const PhotoStore = Domain.ExternalSystem(
  'PhotoStore',
  {
    /** The bytes, null when there is no such photo. */
    read: { args: { key: Schema.String }, success: Schema.NullOr(Schema.Uint8Array) },
    /** Their smaller copies go with them. A photo already gone is the outcome wanted. */
    remove: { args: { keys: Schema.Array(Schema.String) } },
    /** Everything this person ever photographed. */
    removeAll: { args: { person: PersonId } },
  },
  { description: 'The photos of meals.' },
);
