import { expect, it } from '@effect/vitest';
import { Session, Unauthorized } from '@gloups/domain/Session.middleware';

it("reaches the domain's session through its public path", () => {
  expect(Session.error).toBe(Unauthorized);
});
