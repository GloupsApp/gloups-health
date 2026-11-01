import { defineConfig } from "vite-plus";

import {
  buildTask,
  dependencyBuildTasks,
  typecheckTask,
  uncachedTask,
} from "../../tools/vite-tasks";

const buildEnvironment = [
  "EXPO_NO_DOTENV",
  "SENTRY_DISABLE_AUTO_UPLOAD",
  "SENTRY_ORG",
  "SENTRY_PROJECT",
  "SENTRY_URL",
];

export default defineConfig({
  run: {
    tasks: {
      "check-types": typecheckTask(
        "sb-rn-get-stories && tsc --project tsconfig.json && tsc --project tsconfig.config.json && tsc --project tsconfig.test.json && tsc --project tsconfig.storybook.json",
        [".rnstorybook/storybook.requires.ts"]
      ),
      "check-unit": uncachedTask(
        "EXPO_PUBLIC_API_URL=https://api.example.test bun test ./test",
        ["check-types", ...dependencyBuildTasks]
      ),
      compile: buildTask(
        "expo export --platform all --source-maps",
        ["dist/**"],
        buildEnvironment
      ),
      "export-storybook": buildTask(
        "STORYBOOK_ENABLED=true STORYBOOK_SERVER=false STORYBOOK_DISABLE_TELEMETRY=1 expo export --platform all --output-dir dist-storybook",
        ["dist-storybook/**"],
        buildEnvironment
      ),
      serve: uncachedTask("expo start --port 8085"),
      "serve-storybook": uncachedTask(
        "STORYBOOK_ENABLED=true STORYBOOK_DISABLE_TELEMETRY=1 expo start --port 8086",
        dependencyBuildTasks
      ),
      "upload-sourcemaps": uncachedTask("sentry-expo-upload-sourcemaps dist", [
        "compile",
      ]),
    },
  },
});
