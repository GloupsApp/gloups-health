import { Reflector } from "@nestjs/core";

/** An explicit endpoint policy for infrastructure probes that require anonymous access. */
// oxlint-disable-next-line typescript/no-invalid-void-type -- Nest's void decorator parameter preserves argumentless @Public() while its transform stores a boolean.
export const Public = Reflector.createDecorator<void, boolean>({
  transform: () => true,
});
