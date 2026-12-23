import { expect, it } from 'bun:test';

import { PersonId } from '@gloups/domain/Person.id';

it("reaches the domain's ids through their public path", () => {
  expect(PersonId.make('sam')).toBe(PersonId.make('sam'));
});
