import { defineConfig } from "vite-plus";

import { buildTask, typecheckTask, uncachedTask } from "../../tools/vite-tasks";

export default defineConfig({
  run: {
    tasks: {
      "check-types": typecheckTask(
        "tsc --project tsconfig.json --noEmit && tsc --project tsconfig.test.json"
      ),
      "check-web": uncachedTask("bun test test/web.test.ts", ["compile"]),
      compile: buildTask(
        "tsc --project tsconfig.json && tsc-alias -p tsconfig.json --resolve-full-paths"
      ),
    },
  },
});
