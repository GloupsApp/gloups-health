import "reflect-metadata";
import { AppModule } from "@api/app.module";
import { openApiSchemas } from "@api/openapi";
import { NestFactory } from "@nestjs/core";
import { NodeAdapter } from "@nestjs/platform-node";
import { SwaggerModule } from "@nestjs/swagger";
import { z } from "zod";

const app = await NestFactory.create(AppModule, new NodeAdapter(), {
  abortOnError: false,
  logger: false,
  preview: true,
});

try {
  const { components, info, openapi, paths } = SwaggerModule.createDocument(
    app,
    {
      components: {
        securitySchemes: {
          session: {
            in: "cookie",
            name: "gloups.session_token",
            type: "apiKey",
          },
        },
      },
      info: { title: "Gloups Account API", version: "1.0.0" },
      openapi: "3.1.0",
    },
    { autoTagControllers: false, onlyIncludeDecoratedEndpoints: true }
  );

  const schemas = Object.fromEntries(
    Object.entries(openApiSchemas).map(([name, schema]) => [
      name,
      z.toJSONSchema(schema),
    ])
  );

  const sortedPaths = Object.fromEntries(
    Object.entries(paths).toSorted(([first], [second]) =>
      first.localeCompare(second, "en")
    )
  );

  process.stdout.write(
    `${JSON.stringify(
      {
        components: {
          ...components,
          schemas: { ...components?.schemas, ...schemas },
        },
        info,
        openapi,
        paths: sortedPaths,
      },
      null,
      2
    )}\n`
  );
} finally {
  await app.close();
}
