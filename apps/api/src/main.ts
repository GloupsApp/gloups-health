import "reflect-metadata";
import { AppModule } from "@api/app.module";
import { ApiConfig } from "@api/config";
import type { DevelopmentGraphOptions } from "@api/development-graph";
import {
  readDevelopmentGraphOptions,
  writeDevelopmentGraph,
} from "@api/development-graph";
import {
  configureHttpApplication,
  httpApplicationOptions,
} from "@api/http-application";
import { NestFactory, PartialGraphHost, SerializedGraph } from "@nestjs/core";
import { NodeAdapter } from "@nestjs/platform-node";
import type { NestNodeApplication } from "@nestjs/platform-node";

let app: NestNodeApplication | undefined;
let graphOptions: DevelopmentGraphOptions | undefined;

try {
  graphOptions = readDevelopmentGraphOptions(process.env);
  app = await NestFactory.create<NestNodeApplication>(
    AppModule,
    new NodeAdapter(),
    {
      ...httpApplicationOptions,
      abortOnError: false,
      snapshot: graphOptions !== undefined,
    }
  );

  const config = app.get(ApiConfig);

  configureHttpApplication(app);
  app.enableShutdownHooks();

  if (graphOptions?.exportOnly) {
    await app.init();
  } else {
    await app.listen(config.PORT, config.API_HOST);
    process.stdout.write(`Gloups API listening on ${config.PORT}\n`);
  }

  if (graphOptions) {
    const file = await writeDevelopmentGraph(
      app.get(SerializedGraph).toString()
    );

    process.stdout.write(`Nest graph exported to ${file}\n`);

    if (graphOptions.exportOnly) {
      await app.close();
    }
  }
} catch {
  try {
    const partial = graphOptions && PartialGraphHost.toString();

    if (partial) {
      await writeDevelopmentGraph(partial, true);
    }
  } catch {
    process.stderr.write("Development graph export failed\n");
  }

  await app?.close();
  process.stderr.write("API startup failed\n");
  process.exitCode = 1;
}
