import * as Schema from 'effect/Schema';

/** Who an account belongs to: the id Better Auth gave them. It holds no dot. */
export const PersonId = Schema.String.pipe(Schema.brand('PersonId'));
export type PersonId = typeof PersonId.Type;
