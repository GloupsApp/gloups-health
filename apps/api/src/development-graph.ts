import { chmod, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

export interface DevelopmentGraphOptions {
  exportOnly: boolean;
}

const readFlag = (value: string | undefined, name: string): boolean => {
  if (value === undefined || value === "0") {
    return false;
  }

  if (value !== "1") {
    throw new Error(`${name} must be 0 or 1`);
  }

  return true;
};

/** Snapshot collection is an explicit development bootstrap option. */
export const readDevelopmentGraphOptions = (
  environment: NodeJS.ProcessEnv
): DevelopmentGraphOptions | undefined => {
  const enabled = readFlag(
    environment["GLOUPS_NEST_GRAPH_EXPORT"],
    "GLOUPS_NEST_GRAPH_EXPORT"
  );

  const exportOnly = readFlag(
    environment["GLOUPS_NEST_GRAPH_EXPORT_ONLY"],
    "GLOUPS_NEST_GRAPH_EXPORT_ONLY"
  );

  if (!(enabled || exportOnly)) {
    return;
  }

  if ((environment["NODE_ENV"] ?? "development") !== "development") {
    throw new Error("Nest graph export requires NODE_ENV=development");
  }

  if (!enabled) {
    throw new Error(
      "Graph export-only mode requires GLOUPS_NEST_GRAPH_EXPORT=1"
    );
  }

  return { exportOnly };
};

const graphDirectory = fileURLToPath(
  new URL("../../../.local/nest/", import.meta.url)
);

/** Keep failed bootstraps separate from the last complete graph. */
export const writeDevelopmentGraph = async (
  serializedGraph: string,
  partial = false,
  directory = graphDirectory
): Promise<string> => {
  const file = path.join(
    directory,
    partial ? "graph.partial.json" : "graph.json"
  );

  await mkdir(directory, { mode: 0o700, recursive: true });
  await writeFile(file, serializedGraph, { mode: 0o600 });
  await chmod(file, 0o600);

  return file;
};
