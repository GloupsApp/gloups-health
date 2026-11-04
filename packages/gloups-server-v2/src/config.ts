import { Config, Schema } from "effect";

const requiredSecret = Schema.RedactedFromValue(Schema.NonEmptyString);

export const serverConfig = Config.all({
  databaseUrl: Config.schema(requiredSecret, "DATABASE_URL"),
  hostname: Config.String("HOST").pipe(Config.withDefault("127.0.0.1")),
  jwtSecret: Config.schema(requiredSecret, "JWT_SECRET"),
  port: Config.schema(
    Schema.Int.check(Schema.isBetween({ maximum: 65_535, minimum: 0 })),
    "PORT"
  ).pipe(Config.withDefault(3001)),
});
