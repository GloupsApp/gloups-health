import { copyFile, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import { createClient } from "@hey-api/openapi-ts";

const [source] = process.argv.slice(2);
const committedSpec = new URL("../generated/openapi.json", import.meta.url);

await mkdir(new URL("../generated", import.meta.url), { recursive: true });

await createClient({
  input: source ?? fileURLToPath(committedSpec),
  output: { importFileExtension: ".js", path: "generated/client" },
  plugins: [
    "@hey-api/typescript",
    { baseUrl: "/", name: "@hey-api/client-fetch" },
    { compatibilityVersion: 4, dates: { offset: true }, name: "zod" },
    { name: "@hey-api/sdk", validator: { request: true, response: true } },
  ],
});

if (source) {
  await copyFile(source, committedSpec);
}
