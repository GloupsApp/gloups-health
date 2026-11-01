import { defineConfig } from "vite-plus";

import { buildTask, typecheckTask, uncachedTask } from "../../tools/vite-tasks";

export default defineConfig({
  run: {
    tasks: {
      "check-types": typecheckTask("tsc --project tsconfig.json"),
      compile: buildTask(
        "tsc --project tsconfig.build.json && tsc-alias -p tsconfig.build.json --resolve-full-paths"
      ),
      serve: uncachedTask(
        "node --env-file=.env.local --import ./dist/instrumentation.js --watch dist/main.js"
      ),
    },
  },
});
