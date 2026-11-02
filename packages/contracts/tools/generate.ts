import { mkdir, writeFile } from "node:fs/promises";

import { createClient } from "@hey-api/openapi-ts";
import { z } from "zod";

import {
  accountViewSchema,
  apiErrorSchema,
  companionCommandSchema,
  companionCommandResultSchema,
  companionDayViewSchema,
  companionSettingsSchema,
  mobileTelemetryAcceptedSchema,
  mobileTelemetryBatchSchema,
} from "../src/index.ts";

const jsonResponse = (description: string, schema: { $ref: string }) => ({
  content: { "application/json": { schema } },
  description,
});

const errorResponse = jsonResponse("Request failed", {
  $ref: "#/components/schemas/ApiError",
});

const document = {
  components: {
    schemas: {
      AccountView: z.toJSONSchema(accountViewSchema),
      ApiError: z.toJSONSchema(apiErrorSchema),
      CompanionCommand: z.toJSONSchema(companionCommandSchema),
      CompanionCommandResult: z.toJSONSchema(companionCommandResultSchema),
      CompanionDayView: z.toJSONSchema(companionDayViewSchema),
      CompanionSettings: z.toJSONSchema(companionSettingsSchema),
      MobileTelemetryAccepted: z.toJSONSchema(mobileTelemetryAcceptedSchema),
      MobileTelemetryBatch: z.toJSONSchema(mobileTelemetryBatchSchema),
    },
    securitySchemes: {
      session: { in: "cookie", name: "gloups.session_token", type: "apiKey" },
    },
  },
  info: { title: "Gloups Account API", version: "1.0.0" },
  openapi: "3.1.0",
  paths: {
    "/api/companion/commands": {
      post: {
        operationId: "applyCompanionCommand",
        requestBody: {
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/CompanionCommand" },
            },
          },
          required: true,
        },
        responses: {
          "201": jsonResponse("Committed command and current companion state", {
            $ref: "#/components/schemas/CompanionCommandResult",
          }),
          "400": errorResponse,
          "401": errorResponse,
          "403": errorResponse,
          "404": errorResponse,
          "409": errorResponse,
          "413": errorResponse,
          "503": errorResponse,
        },
        security: [{ session: [] }],
      },
    },
    "/api/companion/commands/{commandId}": {
      get: {
        operationId: "getCompanionCommand",
        parameters: [
          {
            in: "path",
            name: "commandId",
            required: true,
            schema: { format: "uuid", type: "string" },
          },
        ],
        responses: {
          "200": jsonResponse("Command receipt and current companion state", {
            $ref: "#/components/schemas/CompanionCommandResult",
          }),
          "400": errorResponse,
          "401": errorResponse,
          "403": errorResponse,
          "404": errorResponse,
          "503": errorResponse,
        },
        security: [{ session: [] }],
      },
    },
    "/api/companion/days/{date}": {
      get: {
        operationId: "getCompanionDay",
        parameters: [
          {
            in: "path",
            name: "date",
            required: true,
            schema: { format: "date", type: "string" },
          },
        ],
        responses: {
          "200": jsonResponse("Current policy-checked day", {
            $ref: "#/components/schemas/CompanionDayView",
          }),
          "400": errorResponse,
          "401": errorResponse,
          "403": errorResponse,
          "503": errorResponse,
        },
        security: [{ session: [] }],
      },
    },
    "/api/companion/settings": {
      get: {
        operationId: "getCompanionSettings",
        responses: {
          "200": jsonResponse("Current companion settings", {
            $ref: "#/components/schemas/CompanionSettings",
          }),
          "400": errorResponse,
          "401": errorResponse,
          "403": errorResponse,
          "503": errorResponse,
        },
        security: [{ session: [] }],
      },
    },
    "/api/me": {
      get: {
        operationId: "getCurrentAccount",
        responses: {
          "200": jsonResponse("Current account", {
            $ref: "#/components/schemas/AccountView",
          }),
          "400": errorResponse,
          "401": errorResponse,
          "403": errorResponse,
          "503": errorResponse,
        },
        security: [{ session: [] }],
        summary: "Retrieve the account owned by the verified session",
      },
    },
    "/api/telemetry/mobile": {
      post: {
        operationId: "recordMobileTelemetry",
        requestBody: {
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/MobileTelemetryBatch" },
            },
          },
          required: true,
        },
        responses: {
          "202": jsonResponse("Mobile operational events accepted", {
            $ref: "#/components/schemas/MobileTelemetryAccepted",
          }),
          "400": errorResponse,
          "413": errorResponse,
          "429": errorResponse,
          "503": errorResponse,
        },
        security: [],
        summary: "Record bounded anonymous mobile operational events",
      },
    },
  },
};

await mkdir(new URL("../generated", import.meta.url), { recursive: true });

await writeFile(
  new URL("../generated/openapi.json", import.meta.url),
  `${JSON.stringify(document, null, 2)}\n`
);

await createClient({
  input: document,
  output: { importFileExtension: ".js", path: "generated/client" },
  plugins: [
    "@hey-api/typescript",
    "@hey-api/client-fetch",
    { compatibilityVersion: 4, dates: { offset: true }, name: "zod" },
    { name: "@hey-api/sdk", validator: { request: true, response: true } },
  ],
});
