import { Effect, Schema, SchemaIssue, SchemaTransformation } from 'effect';
import type { z } from 'zod';

/** Lets a shared contract, still written in Zod, sit inside an endpoint's schema. */
export function fromZod<Output>(schema: z.ZodType<Output>) {
  return Schema.Unknown.pipe(
    Schema.decodeTo(
      Schema.declare((_value: unknown): _value is Output => true),
      SchemaTransformation.transformEffect<Output, unknown>({
        decode: (input) => {
          const parsed = schema.safeParse(input);
          return parsed.success
            ? Effect.succeed(parsed.data)
            : Effect.fail(new SchemaIssue.InvalidValue({ message: 'invalid' }));
        },
        encode: Effect.succeed,
      }),
    ),
  );
}
