import { defineConfig } from "vite-plus";

import { buildTask, typecheckTask, uncachedTask } from "../../tools/vite-tasks";

export default defineConfig({
  run: {
    tasks: {
      "check-types": typecheckTask(
        "tsc --project tsconfig.json --noEmit && tsc --project tsconfig.posthog.json --noEmit && tsc --project tsconfig.config.json && tsc --project tsconfig.test.json"
      ),
      "check-unit": uncachedTask("bun test ./test", ["compile"]),
      compile: buildTask(
        "tsc --project tsconfig.json && tsc-alias -p tsconfig.json --resolve-full-paths && tsc --project tsconfig.posthog.json && tsc-alias -p tsconfig.posthog.json --resolve-full-paths"
      ),
    },
  },
});
