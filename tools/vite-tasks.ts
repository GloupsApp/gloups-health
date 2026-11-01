import type { UserConfig } from "vite-plus";

type Task = Extract<
  NonNullable<NonNullable<UserConfig["run"]>["tasks"]>[string],
  { command: string | string[] }
>;

type TaskDependency = NonNullable<Task["dependsOn"]>[number];

type TaskCache = Exclude<Task["cache"], boolean | undefined>;

const dependencyBuilds: TaskDependency[] = [
  { from: ["dependencies", "devDependencies"], task: "compile" },
];

const cacheFor = (output: string[], env: string[] = []): TaskCache => ({
  env,
  input: [
    { auto: true },
    ...output.flatMap((pattern) =>
      pattern.startsWith("!") ? [] : [`!${pattern}`]
    ),
    { base: "workspace", pattern: "tsconfig.paths.json" },
    { base: "workspace", pattern: "package.json" },
    { base: "workspace", pattern: "bun.lock" },
    { base: "workspace", pattern: "tools/vite-tasks.ts" },
  ],
  output,
  untrackedEnv: ["DO_NOT_TRACK"],
});

export const buildTask = (
  command: string,
  outputs: string[] = ["dist/**"],
  env: string[] = []
): Task => ({
  cache: cacheFor(outputs, ["EXPO_PUBLIC_*", "NODE_ENV", ...env]),
  command: `(${command})`,
  dependsOn: ["check-types", ...dependencyBuilds],
});

export const typecheckTask = (
  command: string,
  outputs: string[] = []
): Task => ({
  cache: cacheFor(outputs),
  command: `(${command})`,
  dependsOn: [
    ...dependencyBuilds,
    { from: ["dependencies", "devDependencies"], task: "check-types" },
  ],
});

export const uncachedTask = (
  command: string,
  dependsOn: TaskDependency[] = []
): Task => ({
  cache: false,
  command,
  dependsOn,
});

export const dependencyBuildTasks = dependencyBuilds;
