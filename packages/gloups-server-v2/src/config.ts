import { Config, Schema } from "effect";

export const serverConfig = Config.all({
  hostname: Config.String("HOST").pipe(Config.withDefault("127.0.0.1")),
  jwtSecret: Config.schema(
    Schema.RedactedFromValue(Schema.NonEmptyString),
    "JWT_SECRET"
  ),
  port: Config.schema(
    Schema.Int.check(Schema.isBetween({ maximum: 65_535, minimum: 0 })),
    "PORT"
  ).pipe(Config.withDefault(3001)),
});
