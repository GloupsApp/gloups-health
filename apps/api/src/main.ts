import "reflect-metadata";
import { AppModule } from "@api/app.module";
import { ApiConfig } from "@api/config";
import {
  configureHttpApplication,
  httpApplicationOptions,
} from "@api/http-application";
import { NestFactory } from "@nestjs/core";
import { NodeAdapter } from "@nestjs/platform-node";
import type { NestNodeApplication } from "@nestjs/platform-node";

let app: NestNodeApplication | undefined;

try {
  app = await NestFactory.create<NestNodeApplication>(
    AppModule,
    new NodeAdapter(),
    {
      ...httpApplicationOptions,
      abortOnError: false,
    }
  );

  const config = app.get(ApiConfig);

  configureHttpApplication(app);
  app.enableShutdownHooks();

  await app.listen(config.PORT, config.API_HOST);
  process.stdout.write(`Gloups API listening on ${config.PORT}\n`);
} catch {
  await app?.close();
  process.stderr.write("API startup failed\n");
  process.exitCode = 1;
}
