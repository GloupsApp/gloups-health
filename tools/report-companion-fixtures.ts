import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { runFixtureReport } from "../apps/mobile/src/companion-prototype/fixture-report.ts";

const root = fileURLToPath(new URL("../", import.meta.url));
const directory = path.join(root, "apps/mobile/.e2e/companion-fixtures");
const output = path.join(directory, "report.json");
const report = runFixtureReport();

await mkdir(directory, { recursive: true });

await writeFile(output, `${JSON.stringify(report, null, 2)}\n`);

process.stdout.write(
  `${report.positiveCases.length} fictional briefs, ${report.negativeCases.length} negative challenges, and ${report.inputCases.length} rejected-input checks.\nReport: ${output}\n`
);

if (!report.passed) {
  throw new Error("The synthetic companion fixture report failed.");
}
