import { Reflector } from "@nestjs/core";

/** An explicit endpoint policy for infrastructure probes that require anonymous access. */
export const Public = Reflector.createDecorator<undefined, boolean>({
  transform: () => true,
});
