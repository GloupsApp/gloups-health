import { copyFile, mkdir } from "node:fs/promises";

import { createClient } from "@hey-api/openapi-ts";

const [source] = process.argv.slice(2);

if (!source) {
  throw new Error("An OpenAPI document path is required");
}

await mkdir(new URL("../generated", import.meta.url), { recursive: true });

await createClient({
  input: source,
  output: { importFileExtension: ".js", path: "generated/client" },
  plugins: [
    "@hey-api/typescript",
    { baseUrl: "/", name: "@hey-api/client-fetch" },
    { compatibilityVersion: 4, dates: { offset: true }, name: "zod" },
    { name: "@hey-api/sdk", validator: { request: true, response: true } },
  ],
});

await copyFile(source, new URL("../generated/openapi.json", import.meta.url));
