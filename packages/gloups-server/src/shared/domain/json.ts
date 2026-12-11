import { Effect, Schema } from 'effect';

const Json = Schema.fromJsonString(Schema.Unknown);

/** A value the code built itself, as JSON text. A value JSON cannot hold is a defect. */
export const toJson = (value: unknown): Effect.Effect<string> => Schema.encodeEffect(Json)(value).pipe(Effect.orDie);

/** JSON text from outside, as a value still to be checked. */
export const fromJson = (input: string): Effect.Effect<unknown, Schema.SchemaError> => Schema.decodeEffect(Json)(input);
